import type { Session } from '../../src/shared/types';
/** Plan 2 fields with neutral values, for hand-built test sessions. */
export const P2: Pick<Session, 'pending' | 'agents' | 'tasks' | 'progress' | 'activity' | 'lastTest' | 'promised' | 'peerName' | 'peerNamed' | 'liveStatus' | 'messaged' | 'role' | 'summary' | 'firstPrompt' | 'recentTexts' | 'recent'> = {
  pending: [], agents: [], tasks: [], progress: null, activity: '', lastTest: null, promised: false, peerName: null, peerNamed: false, liveStatus: null, messaged: {}, role: 'solo', summary: null, firstPrompt: '', recentTexts: [], recent: [],
};
