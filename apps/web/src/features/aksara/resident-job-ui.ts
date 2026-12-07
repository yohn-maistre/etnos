import { m } from '../../paraglide/messages.js'
const messages:Record<string,string>={
 'authority-changed':m.rj_authority(),
 'gateway-unconfigured':m.rj_gateway_unconfigured(),
 'gateway-input':m.rj_gateway_input(),
 'provider-quota':m.rj_quota(),
 'provider-unavailable':m.rj_unavailable(),
 'provider-transport':m.rj_transport(),
 'provider-output':m.rj_output(),
 'runtime-budget':m.rj_budget(),
 'runtime-abstained':m.rj_abstained(),
 'runtime-unavailable':m.rj_runtime_unavailable(),
 'runtime-input':m.rj_runtime_input(),
 'runtime-protocol':m.rj_protocol(),
}
export function residentJobMessage(error:string){
 if(error.startsWith('resident:'))return messages[error.slice(9)]??messages['runtime-unavailable']
 if(error==='Model unavailable or invalid output; a new job requires an explicit request')return messages['runtime-unavailable']
 return error
}
