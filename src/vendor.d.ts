// The vendored Autochart modules are plain JavaScript; the game talks to them through these loose types.
declare module "*/audio.mjs" { export const decodeAudioFile: (b: ArrayBuffer) => Promise<any>; }
declare module "*/modelStore.mjs" { export const fetchModelFile: any; export const isCached: any; export const setModelSource: any; export const getModelSource: any; export const componentBaseUrl: any; }
declare module "*/session.js" { export const createPlaySession: (o: any) => any; export class PlayError extends Error { code: string; detail: any; } }
declare module "*/clock.js" { export const createPlayClock: (o: any) => any; }
declare module "*/inputHub.js" { export const createInputHub: (o?: any) => any; }
declare module "*/bindings.js" { export const createBindings: (o?: any) => any; export const defaultBindings: () => any; }
declare module "*/GameEngine.js" { export class GameEngine { constructor(renderer: any); [k: string]: any; } }
declare module "*/parseChart.js" { export const parseChart: (text: string) => any; }
declare module "*/tempoMap.js" { export const buildTempoMap: (sync: any, resolution: number) => any; }
declare module "*/modelCatalog.js" { export const componentFiles: any; export const componentsById: any; export const componentRepo: any; export const fileUrl: any; export const componentClosure: any; }
declare const __LOCAL_MODELS__: boolean;
declare module "*?raw" { const text: string; export default text; }
