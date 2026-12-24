export function mount(root:HTMLElement,read:(args:Record<string,unknown>)=>Promise<unknown>,back:(()=>void)|null,openLink:(url:string)=>void):()=>void;
