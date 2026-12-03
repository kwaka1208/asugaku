// 件数だけを数える。画面のビルドでは Firestore の軽量版（lite）を使うため（web/vite.config.ts）、
// lite の getCount と、テストで使う通常版の getCountFromServer の、あるほうを使う
import * as firestore from 'firebase/firestore';

type CountFn = typeof firestore.getCountFromServer;
const sdk = firestore as unknown as Record<string, CountFn | undefined>;

export const getCount: CountFn = (sdk.getCount ?? sdk.getCountFromServer)!;
