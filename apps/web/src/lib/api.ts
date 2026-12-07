export const API = "/api";
export async function request<T>(path:string, token:string, init:RequestInit={}):Promise<T>{
  const response=await fetch(API+path,{...init,credentials:"include",headers:{"Content-Type":"application/json",Authorization:`Bearer ${token}`,...(init.headers||{})}});
  if(response.status===401) throw new Error("Your session has expired. Please sign in again.");
  const body=await response.json().catch(()=>({message:"Unexpected server response"}));
  if(!response.ok) throw new Error(Array.isArray(body.message)?body.message.join(", "):body.message||"Request failed");
  return body as T;
}
