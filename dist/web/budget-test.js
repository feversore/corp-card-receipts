const endpoint = 'https://world.pionnet.co.kr:8096/budget/budgetMgmt.do?method=selectBudgetCode';
const button = document.querySelector('#check');
const result = document.querySelector('#result');

button.addEventListener('click', async () => {
  button.disabled = true;
  result.textContent = '회사 예산 화면을 확인하고 있습니다…';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const response = await fetch(endpoint, {
      method: 'GET', mode: 'cors', credentials: 'include',
      referrerPolicy: 'no-referrer', cache: 'no-store', redirect: 'error', signal: controller.signal
    });
    if (!response.ok) {
      result.textContent = '회사 서버 응답 오류 · HTTP ' + response.status;
      return;
    }
    const html = new TextDecoder('euc-kr').decode(await response.arrayBuffer());
    const fragment = document.createElement('template');
    fragment.innerHTML = html;
    const options = fragment.content.querySelectorAll('select[name="param_budget_code"] option');
    const hasBudget = Array.from(options).some(option => option.value.trim() && /\d{6}/.test(option.textContent) && option.textContent.includes('팀별월정기예산') && option.textContent.includes('전략기획팀'));
    if (hasBudget) result.textContent = '예산 조회 성공 · 전략기획팀 월 예산을 확인했습니다.';
    else if (fragment.content.querySelector('input[name="login_id"]') || /(?:location[^;\n]{0,100}index\.jsp)/i.test(html))
      result.textContent = '로그인 필요 · 예산 조회 요청에 회사 로그인 안내가 돌아왔습니다.';
    else result.textContent = '응답 수신 · 전략기획팀 월 예산 항목은 확인되지 않았습니다.';
  } catch (error) {
    result.textContent = error.name === 'AbortError' ? '조회 시간 초과 · 45초 동안 응답을 읽지 못했습니다.' : '응답 읽기 실패 · 브라우저 접근 제한, 연결 실패 또는 리디렉션이 원인일 수 있습니다.';
  } finally {
    clearTimeout(timer);
    button.disabled = false;
  }
});
