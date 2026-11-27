import {cleanShop} from './rules.js';

// Shared only by the Safari test page and its tests. No network operations.
export const shortcutName = '파이언넷 영수증 판독';
export const separator = '~PION-SPLIT~';
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export function shortcutURL(page, run) {
  const base = new URL(page);
  base.search = '';
  const url = new URL('shortcuts://x-callback-url/run-shortcut');
  url.searchParams.set('name', shortcutName);
  url.searchParams.set('input', 'clipboard');
  for (const kind of ['cancel', 'error']) {
    base.hash = kind + '/' + run;
    url.searchParams.set('x-' + kind, base.href);
  }
  // Shortcuts treats form-encoded spaces as literal plus signs.
  url.search = url.search.replaceAll('+', '%20');
  return url.href;
}

export function receiptRow(item) {
  const merchant = typeof item?.merchant === 'string' ? cleanShop(item.merchant) : '';
  if (!merchant || /^(?:미확인|미상|알 수 없음|unknown|null)$/i.test(merchant)) return null;
  const date = String(item.date ?? '');
  const day = new Date(date + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(+day) || day.toISOString().slice(0, 10) !== date) return null;
  const business = String(item.business ?? '').replace(/[-\s]/g, '');
  if (!/^\d{10}$/.test(business)) return null;
  const amount = String(item.total ?? '').trim();
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(amount)) return null;
  const total = Number(amount.replaceAll(',', ''));
  if (!Number.isSafeInteger(total) || total <= 0) return null;
  return {date, business, merchant, total};
}

export function parseCallback(hash) {
  const parts = /^#(done|cancel|error)\/([^/?&]+)(?:\/(.*))?$/.exec(hash.split('?')[0]);
  if (!parts || !uuid.test(parts[2])) return null;
  return {kind:parts[1], run:parts[2], data:parts[3] || ''};
}

export function applyCallback(state, cb) {
  if (!cb || state.pending?.run !== cb.run) return false;
  const photoIds = state.pending.photoIds;
  state.pending = null;
  state.review = null;
  state.notice = cb.kind === 'cancel' ? '판독을 취소했습니다. 사진은 그대로 있습니다.' : '판독을 완료하지 못했습니다. 사진에서 다시 시도해 주세요.';
  if (cb.kind !== 'done') return true;
  try {
    if (cb.data.length > 1000000) return true;
    const bytes = Uint8Array.from(atob(decodeURIComponent(cb.data)), ch => ch.charCodeAt(0));
    const groups = new TextDecoder('utf-8', {fatal:true}).decode(bytes).split(separator);
    if (groups.length !== photoIds.length) return true;
    const rows = [];
    const retry = [];
    groups.forEach((group, index) => {
      let result;
      try { result = JSON.parse(group.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '')); } catch {}
      const candidates = Array.isArray(result?.receipts) ? result.receipts : [];
      const valid = candidates.map(receiptRow).filter(Boolean);
      rows.push(...valid.map(row => ({...row, photoId:photoIds[index]})));
      if (!valid.length || valid.length < candidates.length || Number(result?.unreadable) > 0) retry.push(index + 1);
    });
    if (!rows.length) {
      state.notice = '필수 항목을 모두 읽은 영수증이 없습니다. 원본을 확인하고 다시 촬영해 주세요.';
      return true;
    }
    state.review = {rows, retry};
    state.notice = '';
  } catch {}
  return true;
}

// Earlier Safari drafts saved the merchant exactly as returned by the shortcut.
export function restoreReview(state) {
  if (!state.review) return;
  const retry = new Set(state.review.retry);
  state.review.rows = state.review.rows.filter(row => {
    const receipt = receiptRow(row);
    if (receipt) {
      row.merchant = receipt.merchant;
      return true;
    }
    const index = state.photos.findIndex(photo => photo.id === row.photoId);
    if (index >= 0) retry.add(index + 1);
    return false;
  });
  state.review.retry = [...retry].sort((a,b) => a-b);
  if (!state.review.rows.length) {
    state.review = null;
    state.notice = '상호를 확인할 수 없습니다. 사진을 확인하고 다시 시도해 주세요.';
  }
}

export function editPhotos(state, photos) {
  state.photos = photos;
  state.revision++;
  state.review = null;
  state.pending = null;
  state.notice = '';
}
