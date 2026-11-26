import {createState} from './model.js';
const opening = new Promise((resolve,reject) => {
  const request = indexedDB.open('corp-card-receipts.demo',1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore('profiles');
    request.result.createObjectStore('photos');
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
export async function getState(owner) {
  const db = await opening;
  return new Promise((resolve,reject) => {
    const request = db.transaction('profiles').objectStore('profiles').get(owner);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
// Read the latest version inside the write transaction. Parallel tabs queue on the same stores.
export async function update(owner, change, initial) {
  const db = await opening;
  return new Promise((resolve,reject) => {
    const tx = db.transaction(['profiles','photos'],'readwrite');
    const store = tx.objectStore('profiles');
    const request = store.get(owner);
    let result, error;
    request.onsuccess = () => {
      try {
        const state = request.result || (initial && createState(owner,initial.first,initial.last));
        if (!state) throw Error('먼저 예시 계정을 연결해 주세요.');
        const value = change(state,tx.objectStore('photos'));
        store.put(state,owner);
        result = {state,value};
      } catch (e) { error = e; tx.abort(); }
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(error || tx.error || Error('저장을 마치지 못했습니다. 다시 시도해 주세요.'));
  });
}
// Receipt image keys are [owner, string id]. This range also removes orphan images.
export function clearHistory(profile,photos) {
  photos.delete(IDBKeyRange.bound([profile.owner],[profile.owner,[]]));
  profile.receipts=[];
  profile.jobs=[];
  profile.ledger={};
  profile.sequence=0;
  profile.historyVersion=(profile.historyVersion || 0)+1;
}
export async function getPhoto(owner,id) {
  const db = await opening;
  return new Promise((resolve,reject) => {
    const request = db.transaction('photos').objectStore('photos').get([owner,id]);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
