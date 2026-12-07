import { Router } from 'express';
import { getAgentTools, listAgentRuns, getAgentRun, deleteAgentRun } from '../controllers/agentController.js';
import { verifyJWT, requireVerified } from '../middlewares/auth.middleware.js';

// Runs are started over Socket.IO (event "agent_run") so each step can be streamed live.
const router = Router();
router.use(verifyJWT, requireVerified);

router.get('/tools', getAgentTools);
router.get('/runs', listAgentRuns);
router.get('/runs/:id', getAgentRun);
router.delete('/runs/:id', deleteAgentRun);

export default router;
