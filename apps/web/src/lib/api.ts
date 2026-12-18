export const API = "/api";

export class ApiRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ApiRequestError";
  }
}
export async function request<T>(path:string, token:string, init:RequestInit={}):Promise<T>{
  const response=await fetch(API+path,{...init,credentials:"include",headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`,...(init.headers||{})}});
  if(response.status===401) throw new ApiRequestError("Your session has expired. Please sign in again.", response.status);
  const body=await response.json().catch(()=>({message:"Unexpected server response"}));
  if(!response.ok) throw new ApiRequestError(Array.isArray(body.message)?body.message.join(", "):body.message||"Request failed", response.status);
  return body as T;
}
