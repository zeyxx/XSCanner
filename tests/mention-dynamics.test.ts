import { describe, expect, it } from "vitest";
import { deriveMentionDynamics, poissonSurprise } from "../src/metrics/mention-dynamics.js";
import type { AttentionInput } from "../src/collect/attention.js";

const start = Date.parse("2026-12-01T10:00:00Z");
const mint = "9zB5wRarXMj86MymwLumSKA1Dx35zPqqKfcZtK1Spump";
function fixture(values: number[]): AttentionInput {
  const end = start + values.length * 60_000;
  const data = new Uint8Array(82); data[45] = 1;
  return {
    mint, identity: { mint, readAtMs: end+15_000, account: {
      kind:"account", owner:"TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", executable:false, data,
    } },
    counts: { query:mint, rawResponse:{
      data: values.map((tweet_count,i)=>({
        start:new Date(start+i*60_000).toISOString(),
        end:new Date(start+(i+1)*60_000).toISOString(),tweet_count,
      })),meta:{total_tweet_count:values.reduce((a,b)=>a+b,0)},
    },acquisition:{requestStartedAtMs:end+30_000,responseReceivedAtMs:end+31_000,
      queryWindowStartMs:start,queryWindowEndMs:end},availableAtMs:end+32_000 },
  };
}
function computed(values:number[]) {
  const x = fixture(values);
  const result = deriveMentionDynamics(x,x.counts!.availableAtMs!);
  if (result.status !== "computed") throw new Error(result.reason);
  return result;
}
describe("raw mention dynamics; no score or inferred voices",()=>{
  it("steady series has unit velocity and zero acceleration",()=>{
    const r = computed(Array(61).fill(2));
    expect(r.ewma.velocity).toBe(1);
    expect(r.ewma.acceleration).toBe(0);
    expect(r.surprise.baselineMeanPerMin).toBe(2);
    expect(r.windows.map(x=>x.mentions)).toEqual([10,30,120,null,null]);
    expect(r.configHash).toMatch(/^[a-f0-9]{64}$/);
    expect(r).not.toHaveProperty("effective_voices");
    expect(r).not.toHaveProperty("score");
  });
  it("distinguishes recent and old bursts at equal total, all half-lives",()=>{
    const recent = computed([...Array(60).fill(1),20]);
    const old = computed([20,...Array(60).fill(1)]);
    expect(recent.totalMentions).toBe(old.totalMentions);
    expect(recent.ewma.velocity!).toBeGreaterThan(1);
    expect(old.ewma.velocity!).toBeLessThan(1);
    expect(recent.ewma.acceleration!).toBeGreaterThan(0);
    for(let i=0;i<3;i++) expect(recent.decayed[i]!.mentions).toBeGreaterThan(old.decayed[i]!.mentions);
    expect(recent.surprise.probability!).toBeLessThan(old.surprise.probability!);
  });
  it("decay halves an isolated impulse after exactly the specified interval",()=>{
    for(const half of [5,15,60]) {
      const r = computed([8,...Array(half).fill(0)]);
      expect(r.decayed.find(x=>x.halfLifeMin===half)!.mentions).toBeCloseTo(4,10);
    }
  });
  it("does not turn short history into zero-filled windows",()=>{
    const r = computed([0,2]);
    expect(r.windows.every(x=>x.mentions===null)).toBe(true);
    expect(r.ewma.velocity).toBeNull();
    expect(r.surprise).toEqual({baselineMeanPerMin:null,probability:null,reason:"insufficient_prior_minutes"});
  });
  it("zero history gives measured zero but no velocity or empirical surprise",()=>{
    const r = computed(Array(61).fill(0));
    expect(r.totalMentions).toBe(0);
    expect(r.ewma.velocity).toBeNull();
    expect(r.surprise).toEqual({baselineMeanPerMin:0,probability:null,reason:"zero_empirical_baseline"});
  });
  it("excludes the current spike from the baseline",()=>{
    const r = computed([...Array(60).fill(1),20]);
    expect(r.surprise.baselineMeanPerMin).toBe(1);
    expect(r.surprise.probability!).toBeGreaterThan(0);
    expect(r.surprise.probability!).toBeLessThan(1e-15);
  });
  it("refuses a cutoff before input availability and preserves missing evidence",()=>{
    const x = fixture([1,0]);
    expect(deriveMentionDynamics(x,x.counts!.availableAtMs!-1)).toMatchObject({
      status:"unavailable",reason:"observation_not_available_at_cutoff"});
    x.counts=null;
    expect(deriveMentionDynamics(x,start)).toMatchObject({status:"unavailable",reason:"counts_unavailable"});
  });
  it("does not admit gaps even when the response has a correct total",()=>{
    const x=fixture([0,1,0]);
    const raw=x.counts!.rawResponse as {data:unknown[]};
    raw.data.splice(0,1);
    expect(deriveMentionDynamics(x,x.counts!.availableAtMs!)).toMatchObject({status:"unavailable"});
  });
  it("is deterministic and retains window and observation availability",()=>{
    const x=fixture(Array(61).fill(1));
    expect(deriveMentionDynamics(x,x.counts!.availableAtMs!)).toEqual(computed(Array(61).fill(1)));
  });
});
describe("bounded Poisson numerical checks",()=>{
  it("matches simple analytic tails",()=>{
    expect(poissonSurprise(1,1).probability).toBeCloseTo(1-Math.exp(-1),12);
    expect(poissonSurprise(2,1).probability).toBeCloseTo(1-2*Math.exp(-1),12);
    expect(poissonSurprise(3,2).probability).toBeCloseTo(1-5*Math.exp(-2),12);
    expect(poissonSurprise(0,2).probability).toBe(1);
  });
  it("preserves finite small upper tails without false zero",()=>{
    expect(poissonSurprise(20,1).probability).toBeCloseTo(1.5875276010732629e-19,30);
    expect(poissonSurprise(10000,0.01).probability).toBeNull();
  });
  it("abstains for invalid, zero or unsupported baselines",()=>{
    expect(poissonSurprise(1,0).reason).toBe("zero_empirical_baseline");
    expect(poissonSurprise(1,-1).reason).toBe("invalid_poisson_input");
    expect(poissonSurprise(10001,1).reason).toBe("poisson_domain_exceeded");
  });
});

describe("versioned configuration boundary",()=>{
  it("cannot mutate shared config behind its hash",()=>{
    const r=computed(Array(61).fill(1));
    expect(Object.isFrozen(r.config)).toBe(true);
    expect(Object.isFrozen(r.config.halfLivesMin)).toBe(true);
    expect(Object.isFrozen(r.config.windowsMin)).toBe(true);
    expect(Reflect.set(r.config,"fastTauMin",99)).toBe(false);
    expect(Reflect.set(r.config.halfLivesMin,"0",99)).toBe(false);
    expect(computed(Array(61).fill(1)).configHash).toBe(r.configHash);
  });
});
