// Compatibility layer for compositions written against Remotion's API (`--remotion` maps 'remotion' and '@remotion/media' here).
// Independent implementation: no Remotion code is included. Remotion is a trademark of its owners; novamotion is not affiliated.
export * from './index';
import {Audio, Video} from './index';
export const OffthreadVideo = Video;
export const Html5Video = Video;
export const Html5Audio = Audio;
export const getRemotionEnvironment = () => ({isRendering: true, isStudio: false, isPlayer: false, isReadOnlyStudio: false, isClientSideRendering: false});
// registration APIs are inert: novamotion renders the default export of the file you pass
export const Composition = () => null;
export const Still = () => null;
export const Folder = ({children}: {children?: unknown}) => children ?? null;
export const registerRoot = () => {};
