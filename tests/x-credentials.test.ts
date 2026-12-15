import {afterEach,describe,it,expect} from "vitest";
import {mkdtempSync,writeFileSync,rmSync,chmodSync,symlinkSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {resolveXCredential,xCredentialStatus} from "../src/experiment/x-credentials.js";
const dirs:string[]=[];
function setup(){
 const d=mkdtempSync(join(tmpdir(),"x-auth-test-"));dirs.push(d);
 return {env:{},sharedPath:join(d,"shared.env"),projectPath:join(d,"project.env")};
}
const put=(p:string,s:string)=>writeFileSync(p,s,{mode:0o600});
afterEach(()=>{for(const d of dirs.splice(0))rmSync(d,{recursive:true,force:true});});
describe("X CLI credential resolution (no real keys, no network)",()=>{
 it("reports missing independently without inventing validity",()=>{
  expect(xCredentialStatus(setup())).toEqual([
   {name:"X_API_BEARER_TOKEN",status:"missing",source:null},
   {name:"GETXAPI_KEY",status:"missing",source:null},
  ]);
 });
 it("loads the shared private file without printing its values in status",()=>{
  const o=setup();put(o.sharedPath,'GETXAPI_KEY="synthetic-secret"\n');
  expect(resolveXCredential("GETXAPI_KEY",o)).toEqual({value:"synthetic-secret",source:"shared-env"});
  expect(JSON.stringify(xCredentialStatus(o))).not.toContain("synthetic-secret");
 });
 it("keeps the existing project-local file usable and honors explicit environment",()=>{
  const o=setup();put(o.projectPath,"GETXAPI_KEY=local-test\n");
  expect(resolveXCredential("GETXAPI_KEY",o)?.source).toBe("project-env");
  expect(resolveXCredential("GETXAPI_KEY",{...o,env:{GETXAPI_KEY:"explicit-test"}})).toEqual({value:"explicit-test",source:"environment"});
 });
 it("fails closed on conflicting files without leaking values",()=>{
  const o=setup();put(o.projectPath,"GETXAPI_KEY=first\n");put(o.sharedPath,"GETXAPI_KEY=second\n");
  expect(()=>resolveXCredential("GETXAPI_KEY",o)).toThrow(/conflicting/);
  expect(xCredentialStatus(o)[1]).toMatchObject({status:"configuration_error"});
 });
 it("rejects unsafe permissions and symlinks",()=>{
  const o=setup();put(o.sharedPath,"GETXAPI_KEY=test\n");chmodSync(o.sharedPath,0o644);
  expect(()=>resolveXCredential("GETXAPI_KEY",o)).toThrow(/unsafe/);
  chmodSync(o.sharedPath,0o600);symlinkSync(o.sharedPath,o.projectPath);
  expect(()=>resolveXCredential("GETXAPI_KEY",o)).toThrow(/unsafe/);
 });
});
