export class AppError extends Error {constructor(code,message,status=409){super(message);this.code=code;this.status=status;}}
export const fail=(code,message,status)=>{throw new AppError(code,message,status);};
export function publicError(e) {return e instanceof AppError?{code:e.code,message:e.message}:{code:'UNAVAILABLE',message:'연결이 원활하지 않습니다. 잠시 후 다시 시도해 주세요.'};}
