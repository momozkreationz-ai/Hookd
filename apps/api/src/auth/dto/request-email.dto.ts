import { IsEmail, MaxLength } from 'class-validator';
export class RequestEmailDto { @IsEmail() @MaxLength(320) email!: string; }