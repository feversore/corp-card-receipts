import {createApp,request} from './app.js';
import {deviceAPI} from './device.js';
const installed=/\bReceiptDevice\/1\b/.test(navigator.userAgent);
createApp({api:installed?deviceAPI(request):request,installed}).catch(()=>{
  document.querySelector('#app').textContent='앱을 열지 못했습니다. 브라우저 저장공간과 연결을 확인해 주세요.';
});
