const agentOps=Object.freeze(['listProjects','createProject','listRuns','createRun','startRun','pauseRun','resumeRun','cancelRun','status','graph','design','pageDetail','report']);
const browserOps=Object.freeze([...agentOps,'evidence','createAutomationRun','visualHistory','visualCreate','visualConfirm','visualCompare','visualEvidence']);
export function browserActor(peer, trusted) {
  if (trusted && peer===trusted && peer.principal?.kind==='owner' && peer.signal?.aborted===false) return {key:'local-workbench',permissions:browserOps};
}
export function agentActor(agent, agents, admitted) {
  if (typeof agent?.id==='string' && admitted.includes(agent.id) && agents?.get(agent.id)===agent) return {key:`agent:${agent.id}`,permissions:agentOps};
}
