import { Router } from 'express';
import { requireAuth, requireAdminPanel, requireSuperAdmin } from '../middlewares/authMiddleware';
import {
  listPermissions, listRoles, createRole, updateRole, deleteRole,
  listMembers, inviteMember, resendMemberInvite, changeMemberRole, setMemberActive,
} from '../controllers/teamController';

// Mounted at /api/v1/admin/roles
export const roleRouter = Router();
roleRouter.use(requireAuth, requireAdminPanel, requireSuperAdmin);
roleRouter.get('/permissions', listPermissions);
roleRouter.get('/', listRoles);
roleRouter.post('/', createRole);
roleRouter.put('/:id', updateRole);
roleRouter.delete('/:id', deleteRole);

// Mounted at /api/v1/admin/team
export const teamRouter = Router();
teamRouter.use(requireAuth, requireAdminPanel, requireSuperAdmin);
teamRouter.get('/', listMembers);
teamRouter.post('/invite', inviteMember);
teamRouter.post('/:id/resend-invite', resendMemberInvite);
teamRouter.patch('/:id/role', changeMemberRole);
teamRouter.patch('/:id/status', setMemberActive);
