import {Intranet} from '../server/intranet.js';

const month = process.argv[2] ?? '2026-11';
let adapter;
let connection;
let stage = '설정 확인';

try {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('월 형식은 YYYY-MM입니다.');
  adapter = await Intranet.load();
  adapter.ready();
  const login = process.env.PION_ID;
  const password = process.env.PION_PW;
  if (!login || !password) throw new Error('PION_ID와 PION_PW가 필요합니다.');

  stage = '로그인 및 직원 확인';
  const session = await adapter.login({login, password});
  console.log('로그인 및 직원 확인 성공');

  stage = '기존 세션 복원';
  // No password is supplied for the budget lookup, so fallback login cannot succeed.
  connection = await adapter.connect({login, browserState: session.state, identity: session.identity, claimant: session.claimant});
  console.log('기존 세션으로 직원 확인 성공');
  stage = '비용청구 진입 및 예산 선택';
  const document = await connection.document(month);
  console.log(month + ' 전략기획팀 예산 선택 성공');
  stage = '청구 목록 조회';
  const snapshot = await document.snapshot();
  console.log('조회 성공 (' + snapshot.rows.length + '행)');
} catch (error) {
  console.error(stage + ' 실패 · ' + (stage === '설정 확인' ? error.message : error.code ?? error.name));
  process.exitCode = 1;
} finally {
  try { await connection?.close(); } finally { await adapter?.close(); }
}
