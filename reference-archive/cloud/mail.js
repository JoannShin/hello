// Gmail로 메일 한 통을 보낸다 (SMTP, 처음부터 암호화되는 465번). 다른 서비스나 패키지를 쓰지 않는다.
const bytes = (s) => new TextEncoder().encode(s);
const b64 = (s) => btoa(Array.from(bytes(s), (x) => String.fromCharCode(x)).join(''));
const lines = (s) => b64(s).match(/.{1,76}/g).join('\r\n');
const why = (message, hint) => Object.assign(new Error(message), { hint });
const PLAIN = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+$/i; // 주소에 섞인 특수 글자로 다른 명령을 끼워 넣지 못하게

/** connect(): { readable, writable, close } 를 돌려준다. 돌아온 함수는 보냈으면 끝나고, 아니면 hint가 붙은 오류를 낸다 */
export function mailer({ user, password, connect, wait = 15e3 }) {
  return async ({ to, subject, text, html }) => {
    if (!PLAIN.test(to)) throw why('bad address', '메일을 보낼 수 없는 주소예요.');
    let socket, timer;
    const talk = async () => {
      socket = connect();
      const reader = socket.readable.getReader(), writer = socket.writable.getWriter(), decoder = new TextDecoder(); let left = '';
      const answer = async () => { // 여러 줄 답은 "250-", 마지막 줄은 "250 "으로 시작한다
        for (;;) {
          const end = left.match(/^\d{3}(?: .*)?\r?\n/m);
          if (end) { left = left.slice(end.index + end[0].length); return Number(end[0].slice(0, 3)); }
          const { value, done } = await reader.read(); if (done) throw why('closed');
          left += decoder.decode(value, { stream: true });
        }
      };
      const say = async (line, good) => { if (line !== null) await writer.write(bytes(line + '\r\n')); const code = await answer(); if (code !== good) throw Object.assign(why(`smtp ${code}`), { code }); };
      await say(null, 220);
      await say('EHLO pickut', 250);
      try { await say('AUTH PLAIN ' + b64(`\0${user}\0${password.replace(/\s/g, '')}`), 235); } catch (e) { throw e.code >= 500 ? why(e.message, 'Gmail 앱 비밀번호가 맞지 않아요.') : e; }
      await say(`MAIL FROM:<${user}>`, 250);
      try { await say(`RCPT TO:<${to}>`, 250); } catch (e) { throw e.code >= 500 ? why(e.message, '받을 수 없는 주소라고 해요.') : e; }
      await say('DATA', 354);
      const cut = 'pickut-' + crypto.randomUUID(), part = (type, body) => `--${cut}\r\nContent-Type: ${type}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${lines(body)}\r\n`;
      await say([`From: PICKUT <${user}>`, `To: <${to}>`, `Subject: =?UTF-8?B?${b64(subject)}?=`, `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`, `Message-ID: <${crypto.randomUUID()}@${user.split('@')[1]}>`, 'MIME-Version: 1.0', `Content-Type: multipart/alternative; boundary="${cut}"`, '', part('text/plain', text) + part('text/html', html) + `--${cut}--`, '.'].join('\r\n'), 250);
      writer.write(bytes('QUIT\r\n')).catch(() => {}); // 이미 보냈으니 인사는 기다리지 않는다
    };
    const work = talk();
    try { await Promise.race([work, new Promise((_, no) => { timer = setTimeout(() => no(why('timeout')), wait); })]); }
    finally { clearTimeout(timer); work.catch(() => {}); try { Promise.resolve(socket?.close()).catch(() => {}); } catch {} }
  };
}

/** 초대 메일 한 통. url은 서비스가 만든 링크라 그대로 넣어도 안전하다 */
export const inviteMail = (to, url) => ({
  to, subject: 'PICKUT 체험에 초대합니다',
  text: `안녕하세요, PICKUT 체험에 초대합니다.\n\nPICKUT은 광고 레퍼런스를 모아 두고, 기억나는 장면을 말로 찾는 서비스예요.\n아래 링크에서 바로 시작할 수 있어요.\n\n${url}\n\n링크는 14일 동안 한 번만 쓸 수 있으니 다른 사람에게 전하지 말아 주세요.\n초대를 부탁한 적이 없다면 이 메일을 지워 주세요.`,
  html: `<!doctype html><html lang="ko"><body style="margin:0;padding:32px 16px;background:#f4f2f2;font-family:-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;color:#1c1517"><div style="max-width:480px;margin:0 auto;padding:32px;background:#fff;border-radius:16px;line-height:1.7;font-size:15px"><p style="margin:0 0 20px;font-size:22px;font-weight:700">PICKUT</p><p style="margin:0 0 12px;font-size:18px;font-weight:700">PICKUT 체험에 초대합니다</p><p style="margin:0 0 24px">광고 레퍼런스를 모아 두고, 기억나는 장면을 말로 찾는 서비스예요.</p><p style="margin:0 0 24px"><a href="${url}" style="display:inline-block;padding:12px 24px;background:#e50914;color:#fff;text-decoration:none;border-radius:10px;font-weight:700">PICKUT 시작하기</a></p><p style="margin:0 0 12px;font-size:13px;color:#6b6063">버튼이 눌리지 않으면 이 주소를 브라우저에 붙여 넣으세요.<br><span style="word-break:break-all">${url}</span></p><p style="margin:0;font-size:13px;color:#6b6063">링크는 14일 동안 한 번만 쓸 수 있으니 다른 사람에게 전하지 말아 주세요. 초대를 부탁한 적이 없다면 이 메일을 지워 주세요.</p></div></body></html>`,
});
