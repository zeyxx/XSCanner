import {closeSync,constants,fstatSync,openSync,readFileSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {parseEnv} from "node:util";

export const X_CREDENTIAL_NAMES = ["X_API_BEARER_TOKEN","GETXAPI_KEY"] as const;
export type XCredentialName = typeof X_CREDENTIAL_NAMES[number];
type Source = "environment" | "shared-env" | "project-env";
type Options = {env:NodeJS.ProcessEnv;sharedPath:string;projectPath:string};
const defaults = ():Options=>({
  env:process.env,
  sharedPath:join(homedir(),".config","xscanner",".env"),
  projectPath:fileURLToPath(new URL("../../.env",import.meta.url)),
});
function localEnv(path:string):NodeJS.ProcessEnv{
  let fd:number;
  try { fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK); }
  catch(e) {
    if((e as NodeJS.ErrnoException).code==="ENOENT")return {};
    throw new Error("credential file unavailable or unsafe");
  }
  try {
    const s=fstatSync(fd);
    if(!s.isFile()||s.uid!==process.getuid?.()||s.nlink!==1||
       ![0o600,0o400].includes(s.mode&0o777)||s.size>64*1024)
      throw new Error("credential file unavailable or unsafe (owner-only 0600/0400 required)");
    try {return parseEnv(readFileSync(fd,"utf8"));}
    catch {throw new Error("credential file could not be parsed");}
  }finally{closeSync(fd);}
}
/** Explicit process environment wins; never silently choose conflicting local files.
 * A local file is read only after command admission, never during comparison dry-run. */
export function resolveXCredential(name:XCredentialName, options:Options=defaults()):
  {value:string;source:Source}|null{
  const explicit=options.env[name]?.trim();
  if(explicit)return {value:explicit,source:"environment"};
  const shared=localEnv(options.sharedPath)[name]?.trim();
  const project=localEnv(options.projectPath)[name]?.trim();
  if(shared&&project&&shared!==project)throw new Error("conflicting credential files; resolve locally");
  if(shared)return {value:shared,source:"shared-env"};
  if(project)return {value:project,source:"project-env"};
  return null;
}
export function requireXCredential(name:XCredentialName):string{
  const r=resolveXCredential(name);
  if(!r)throw new Error(name+" is not configured; run npm run auth:status");
  return r.value;
}
export function xCredentialStatus(options:Options=defaults()){
  return X_CREDENTIAL_NAMES.map(name=>{
    try {
      const r=resolveXCredential(name,options);
      return {name,status:r?"configured":"missing",source:r?.source??null};
    }catch{
      return {name,status:"configuration_error",source:null};
    }
  });
}
