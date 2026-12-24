export function metrics(query:Record<string,unknown>, reader:(force:boolean)=>Promise<unknown>):Promise<Record<string,unknown>>;
export function brief(reader:(force:boolean)=>Promise<unknown>,force?:boolean):Promise<{daily:{date:string;total:number;cached:number;output:number}[];week:{count:number;rated:number;cost:number}|null}>;
export function configurePrices(root:string):void;
export function refreshPrices():Promise<Record<string,unknown>>;
