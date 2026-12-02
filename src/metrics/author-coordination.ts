import { createHash } from "node:crypto";

/** Experimental sample-only baseline. Account IDs are not independent humans.
 * No authenticity labels, no global score, no claim of provider completeness.
 * Caller must supply normalized, lawfully obtained evidence; no I/O here.
 */
export type ObservedPost = {
  id: string;
  authorId: string;
  mint: string;
  text: string;
  createdAtMs: number;
  availableAtMs: number;
};
export type PostSample = {
  source: string;
  windowStartMs: number;
  windowEndMs: number;
  asOfMs: number;
  posts: readonly ObservedPost[];
};
const CONFIG = Object.freeze({
  maxPosts: 1000, maxAuthors: 256, maxTextLength: 4096,
  maxWindowMs: 7 * 86400000, bucketMs: 300000,
  minTemplateLength: 20, minSharedMints: 2, requireDistinctPostWitnesses: true,
});
const version = "observed-author-coordination-v1";
const configHash = createHash("sha256").update(JSON.stringify(CONFIG)).digest("hex");
const mintShape = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const idShape = /^[A-Za-z0-9_-]{1,128}$/;
const b58 = "[1-9A-HJ-NP-Za-km-z]";
function exactMention(text: string, mint: string): RegExp {
  // mint is restricted to base58 before interpolation. Match a standalone
  // address, not a substring of a longer base58 string.
  return new RegExp(`(?<!${b58})${mint}(?!${b58})`, "g");
}
function trace(p: ObservedPost): string | null {
  const template = p.text.replace(exactMention(p.text,p.mint), "[mint]")
    .normalize("NFKC").toLowerCase().trim().replace(/\s+/gu," ");
  if (template.replace(/\[mint\]/g,"").trim().length < CONFIG.minTemplateLength) return null;
  // Do not export the post text, template or inferred identities.
  return JSON.stringify([p.mint,Math.floor(p.createdAtMs / CONFIG.bucketMs),template]);
}
export function analyzeAuthorSample(sample: PostSample) {
  const base = { version, configHash, source: sample.source, coverage: "observed_sample_only" as const };
  const unknown = (reason: string) => ({...base,status:"unavailable" as const,reason});
  const {windowStartMs:start,windowEndMs:end,asOfMs:asOf,posts} = sample;
  if (!sample.source || sample.source.length > 128 ||
      ![start,end,asOf].every(Number.isSafeInteger) || start >= end || end > asOf ||
      end-start > CONFIG.maxWindowMs) return unknown("invalid_window");
  if (posts.length > CONFIG.maxPosts) return unknown("post_limit");
  // A repeated post ID with conflicting contents is ambiguous, not a new voice.
  const seen = new Map<string,string>();
  const authors = new Map<string,Map<string,{mint:string; postIds:Set<string>}>>();
  const byMint = new Map<string,Set<string>>();
  const postCounts = new Map<string,number>();
  for (const p of posts) {
    if (!idShape.test(p.id) || !idShape.test(p.authorId) || !mintShape.test(p.mint) ||
        typeof p.text !== "string" || p.text.length > CONFIG.maxTextLength ||
        !exactMention(p.text,p.mint).test(p.text) ||
        ![p.createdAtMs,p.availableAtMs].every(Number.isSafeInteger) ||
        p.createdAtMs < start || p.createdAtMs >= end ||
        p.availableAtMs < p.createdAtMs || p.availableAtMs > asOf)
      return unknown("invalid_or_unavailable_post");
    // A post can legitimately mention multiple mints. Validate identity/time/text
    // by post ID, deduplicate its attribution separately by (post ID,mint).
    const signature = JSON.stringify([p.authorId,p.createdAtMs,p.availableAtMs,p.text]);
    const old = seen.get(p.id);
    if (old !== undefined && old !== signature) return unknown("conflicting_post");
    seen.set(p.id,signature);
    const attributions = byMint.get(p.mint) ?? new Set<string>();
    byMint.set(p.mint,attributions);
    const key = JSON.stringify([p.id,p.authorId]);
    if (attributions.has(key)) continue;
    attributions.add(key);
    postCounts.set(p.mint,(postCounts.get(p.mint) ?? 0)+1);
    const traces = authors.get(p.authorId) ?? new Map<string,{mint:string;postIds:Set<string>}>();
    authors.set(p.authorId,traces);
    if (authors.size > CONFIG.maxAuthors) return unknown("author_limit");
    const t = trace(p);
    if (t !== null) {
      const row = traces.get(t) ?? {mint:p.mint,postIds:new Set<string>()};
      row.postIds.add(p.id);
      traces.set(t,row);
    }
  }
  const ids = [...authors.keys()].sort();
  const neighbors = new Map(ids.map(id=>[id,new Set<string>()]));
  let edges = 0;
  // Bounded O(A² * traces). Require a recurring shared trace on distinct mints;
  // sharing the same token or time bucket alone is insufficient.
  for(let i=0;i<ids.length;i++) for(let j=i+1;j<ids.length;j++){
    const a=ids[i]!, b=ids[j]!, left=authors.get(a)!, right=authors.get(b)!;
    // Distinct mint attributions of a single shared post are not independent
    // events. Aggregate witnesses by mint, then require two distinct post IDs
    // on each side for a pair of different mints.
    const shared = new Map<string,{left:Set<string>;right:Set<string>}>();
    for(const [t,l] of left){
      const r=right.get(t);
      if(!r) continue;
      const w=shared.get(l.mint) ?? {left:new Set<string>(),right:new Set<string>()};
      for(const id of l.postIds) w.left.add(id);
      for(const id of r.postIds) w.right.add(id);
      shared.set(l.mint,w);
    }
    if(shared.size < CONFIG.minSharedMints) continue;
    const witnesses=[...shared.values()];
    const different=(a:Set<string>,b:Set<string>) => a.size>1 || b.size>1 || a.values().next().value!==b.values().next().value;
    let independent=false;
    for(let i=0;i<witnesses.length&&!independent;i++){
      for(let j=i+1;j<witnesses.length;j++){
        const a=witnesses[i]!,b=witnesses[j]!;
        if(different(a.left,b.left)&&different(a.right,b.right)){independent=true;break;}
      }
    }
    if(!independent) continue;
    neighbors.get(a)!.add(b); neighbors.get(b)!.add(a); edges++;
  }
  // Aggregate per-mint induced graphs. Do not let an author absent from the
  // target mint bridge two authors on that mint. Only collapse a complete
  // component; a chain of weakly related authors is left unresolved.
  const tokens = [...byMint].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([mint,keys])=>{
    const present = new Set([...keys].map(k=>(JSON.parse(k) as [string,string])[1]));
    const visited = new Set<string>();
    const groupSizes:number[]=[];
    let ambiguousComponents=0;
    for(const id of [...present].sort()){
      if(visited.has(id)) continue;
      const stack=[id], group:string[]=[]; visited.add(id);
      while(stack.length){
        const u=stack.pop()!; group.push(u);
        for(const v of neighbors.get(u)!) if(present.has(v)&&!visited.has(v)){
          visited.add(v); stack.push(v);
        }
      }
      if(group.length===1){groupSizes.push(1);continue;}
      const clique=group.every(u=>group.every(v=>u===v||neighbors.get(u)!.has(v)));
      if(clique) groupSizes.push(group.length);
      else {ambiguousComponents++; groupSizes.push(...group.map(()=>1));}
    }
    return {mint,observedMentions:postCounts.get(mint)!,observedAuthors:present.size,
      heuristicGroupCount:groupSizes.length,groupSizes:groupSizes.sort((a,b)=>b-a),
      ambiguousComponents};
  });
  return {...base,status:"computed" as const,windowStartMs:start,windowEndMs:end,
    evidenceAsOfMs:asOf,distinctPosts:seen.size,distinctAuthors:authors.size,
    recurringTraceEdges:edges,tokens};
}
