import {xCredentialStatus} from "../src/experiment/x-credentials.js";

if(process.argv.length!==2)throw new Error("usage: npm run auth:status");
console.log(JSON.stringify({checks:xCredentialStatus(),networkRequests:0,validity:"not_checked"},null,2));
