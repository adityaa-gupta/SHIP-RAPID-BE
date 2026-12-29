import { Request, Response } from 'express';
import type { ZodTypeAny, infer as Infer } from 'zod';
import adminRoleService from '../services/adminRoleService';
import teamService from '../services/teamService';
import { successResponse, errorResponse } from '../helpers/responseHelper';
import { AppError } from '../lib/AppError';
import { PERMISSION_GROUPS } from '../constants/permissions';
import { idParamSchema, roleSchema, inviteMemberSchema, memberRoleSchema, memberStatusSchema } from '../validators/teamValidator';

const parse = <S extends ZodTypeAny>(schema: S, input: unknown): Infer<S> => {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0]?.message ?? 'Invalid input data', parsed.error.format());
  return parsed.data;
};

const handler = (name: string, fn: (req: Request, res: Response) => Promise<unknown>) =>
  async (req: Request, res: Response): Promise<void> => {
    try {
      await fn(req, res);
    } catch (error) {
      if (error instanceof AppError) {
        errorResponse(res, error.code, error.message, error.details, error.statusCode);
        return;
      }
      console.error(`${name}:`, error);
      errorResponse(res, 'INTERNAL_SERVER_ERROR', 'An unexpected error occurred', null, 500);
    }
  };

const id = (req: Request): string => parse(idParamSchema, req.params).id;

export const listPermissions = handler('listPermissions', async (_req, res) => successResponse(res, { groups: PERMISSION_GROUPS }));

export const listRoles = handler('listRoles', async (_req, res) => successResponse(res, { roles: await adminRoleService.list() }));
export const createRole = handler('createRole', async (req, res) =>
  successResponse(res, { role: await adminRoleService.create(parse(roleSchema, req.body), req.user!.id) }, null, 201));
export const updateRole = handler('updateRole', async (req, res) =>
  successResponse(res, { role: await adminRoleService.update(id(req), parse(roleSchema, req.body), req.user!.id) }));
export const deleteRole = handler('deleteRole', async (req, res) => {
  await adminRoleService.remove(id(req), req.user!.id);
  successResponse(res, { message: 'Role deleted' });
});

export const listMembers = handler('listMembers', async (_req, res) => successResponse(res, { members: await teamService.list() }));
export const inviteMember = handler('inviteMember', async (req, res) =>
  successResponse(res, { member: await teamService.invite(parse(inviteMemberSchema, req.body), req.user!.id) }, null, 201));
export const resendMemberInvite = handler('resendMemberInvite', async (req, res) => {
  await teamService.resendInvite(id(req), req.user!.id);
  successResponse(res, { message: 'Invite sent' });
});
export const changeMemberRole = handler('changeMemberRole', async (req, res) =>
  successResponse(res, { member: await teamService.changeRole(id(req), parse(memberRoleSchema, req.body).roleId, req.user!.id) }));
export const setMemberActive = handler('setMemberActive', async (req, res) =>
  successResponse(res, { member: await teamService.setActive(id(req), parse(memberStatusSchema, req.body).active, req.user!.id) }));
