import {describe,expect,it} from "vitest";
import {analyzeAuthorSample,type ObservedPost,type PostSample} from "../src/metrics/author-coordination.js";

const start=Date.parse("2026-12-01T10:00:00Z");
const m1="9zB5wRarXMj86MymwLumSKA1Dx35zPqqKfcZtK1Spump";
const m2="EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const m3="2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo";
function post(authorId:string,mint:string,n:number,template="This is an experimental repeated template") : ObservedPost{
 return {id:authorId+"-"+n,authorId,mint,text:template+" "+mint,createdAtMs:start+n*1000,availableAtMs:start+900000};
}
function sample(posts:ObservedPost[]):PostSample{
 return {source:"synthetic-fixture",windowStartMs:start,windowEndMs:start+600000,asOfMs:start+900000,posts};
}
function result(posts:ObservedPost[]){
 const r=analyzeAuthorSample(sample(posts));
 if(r.status!=="computed")throw new Error(r.reason);
 return r;
}
describe("sample-only recurring author coordination",()=>{
 it("counts unique authors and deduplicates replayed posts without inventing independent voices",()=>{
  const p=post("a",m1,1);
  const r=result([p,p,post("a",m1,2),post("b",m1,3)]);
  expect(r).toMatchObject({distinctPosts:3,distinctAuthors:2,recurringTraceEdges:0,
   tokens:[{observedMentions:3,observedAuthors:2,heuristicGroupCount:2}]});
  expect(r).not.toHaveProperty("effective_voices");
  expect(r).not.toHaveProperty("authenticity");
 });
 it("does not collapse a single-mint synchronized organic-looking burst",()=>{
  const r=result(["a","b","c","d"].map((a,i)=>post(a,m1,i)));
  expect(r.recurringTraceEdges).toBe(0);
  expect(r.tokens[0]!.heuristicGroupCount).toBe(4);
 });
 it("detects repeated matching behavior across two mints, as hypothesis only",()=>{
  const p=["a","b","c"].flatMap((a,i)=>[post(a,m1,i),post(a,m2,i+10)]);
  p.push(post("d",m1,20,"An unrelated observation with different wording"));
  const r=result(p);
  expect(r.recurringTraceEdges).toBe(3);
  expect(r.tokens.find(x=>x.mint===m1)).toMatchObject({observedAuthors:4,heuristicGroupCount:2,groupSizes:[3,1]});
  expect(r.tokens.find(x=>x.mint===m2)).toMatchObject({observedAuthors:3,heuristicGroupCount:1});
  expect(result([...p].reverse())).toEqual(r);
 });
 it("does not link different templates despite same mint and time",()=>{
  const p=[post("a",m1,1),post("a",m2,2),post("b",m1,3,"Different text despite same token event"),post("b",m2,4,"Different text despite same token event")];
  expect(result(p).recurringTraceEdges).toBe(0);
 });
 it("does not merge a transitive non-clique",()=>{
  const p=[post("a",m1,1),post("a",m2,2),post("b",m1,1),post("b",m2,2),
   post("b",m1,3,"Separate recurrent behavioral trace"),post("b",m3,4,"Separate recurrent behavioral trace"),
   post("c",m1,3,"Separate recurrent behavioral trace"),post("c",m3,4,"Separate recurrent behavioral trace")];
  const r=result(p);
  expect(r.recurringTraceEdges).toBe(2);
  expect(r.tokens.find(x=>x.mint===m1)).toMatchObject({observedAuthors:3,heuristicGroupCount:3,ambiguousComponents:1});
 });
 it("does not bridge through a non-participant of the target mint",()=>{
  const p=[post("a",m1,1),post("c",m1,2),
   post("a",m2,3),post("a",m3,4),post("b",m2,3),post("b",m3,4),
   post("b",m2,5,"Different trace repeated across tokens"),post("b",m3,6,"Different trace repeated across tokens"),
   post("c",m2,5,"Different trace repeated across tokens"),post("c",m3,6,"Different trace repeated across tokens")];
  const r=result(p);
  expect(r.recurringTraceEdges).toBe(2);
  expect(r.tokens.find(x=>x.mint===m1)).toMatchObject({observedAuthors:2,heuristicGroupCount:2});
 });
 it("rejects missing author and post-attribution without a standalone mint",()=>{
  for(const p of [{...post("a",m1,1),authorId:""},{...post("a",m1,1),text:"a ticker only"},
   {...post("a",m1,1),text:"address "+m1+"X"}]){
   expect(analyzeAuthorSample(sample([p]))).toMatchObject({status:"unavailable",reason:"invalid_or_unavailable_post"});
  }
 });
 it("refuses evidence unavailable at cutoff and conflicting duplicate IDs",()=>{
  const p=post("a",m1,1);
  expect(analyzeAuthorSample(sample([{...p,availableAtMs:start+900001}]))).toMatchObject({status:"unavailable"});
  expect(analyzeAuthorSample(sample([p,{...p,authorId:"b"}]))).toMatchObject({reason:"conflicting_post"});
 });
 it("keeps an empty sample distinct from proof of zero population attention",()=>{
  expect(result([])).toMatchObject({coverage:"observed_sample_only",distinctPosts:0,tokens:[]});
 });
 it("enforces input bounds",()=>{
  expect(analyzeAuthorSample(sample(Array.from({length:1001},(_,i)=>post("a",m1,i))))).toMatchObject({reason:"post_limit"});
  expect(analyzeAuthorSample(sample(Array.from({length:257},(_,i)=>post("a"+i,m1,i))))).toMatchObject({reason:"author_limit"});
 });
 it("supports multi-mint attribution of one post without inflating distinct posts",()=>{
  const p={...post("a",m1,1),text:"Two mentioned addresses "+m1+" "+m2};
  expect(result([p,{...p,mint:m2}])).toMatchObject({distinctPosts:1,distinctAuthors:1,
    tokens:[{observedMentions:1},{observedMentions:1}]});
 });
});

describe("independence of recurring evidence",()=>{
 it("does not mistake one multi-mint post per account for recurring behavior",()=>{
  const text="One shared message discussing two different addresses "+m1+" "+m2;
  const a={...post("a",m1,1),text};
  const b={...post("b",m1,2),text};
  const r=result([a,{...a,mint:m2},b,{...b,mint:m2}]);
  expect(r.recurringTraceEdges).toBe(0);
  expect(r.tokens.every(t=>t.heuristicGroupCount===2)).toBe(true);
 });
});
