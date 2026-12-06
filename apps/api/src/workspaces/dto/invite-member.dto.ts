import { IsEmail, IsEnum, MaxLength } from 'class-validator';
import { WorkspaceRole } from '@prisma/client';
export class InviteMemberDto {
  @IsEmail() @MaxLength(320) email!: string;
  @IsEnum(WorkspaceRole) role!: WorkspaceRole;
}