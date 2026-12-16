import React from 'react';
export const SUPPORTED_FLAG_CODES = ['VN','US','CN','TH','LA','RU','EU','GB','SG','MY','ID','PH','KH','JP','KR','TW','HK','BR','IN','CH','PL','TR','GLOBAL'] as const;
export type SupportedFlagCode = (typeof SUPPORTED_FLAG_CODES)[number];
export const LANG_TO_FLAG_CODE: Readonly<Record<string, SupportedFlagCode>> = { vi:'VN', en:'US', zh:'CN', th:'TH', lo:'LA', ru:'RU' };
export interface CountryFlagSvgProps { code: string; size?: 'xs'|'sm'|'md'|'lg'; className?: string; decorative?: boolean; label?: string; }

const H='M0 8h24v8H0z',M='M0 5.3h24v5.4H0z',B='M0 10.7h24V16H0z',Q='M0 4h24v8H0z',D='M0 0l24 16M24 0L0 16',C='M12 0v16M0 8h24';
const F: Record<string, string> = {
  VN:'#D21|#FF0:M12 3.4l1.1 3.4h3.6l-2.9 2.1 1.1 3.4L12 10.2l-2.9 2.1 1.1-3.4-2.9-2.1h3.6z',
  CN:'#D21|#FD0:M4.8 2.2l.6 2h2.1l-1.7 1.2.7 2-1.7-1.2-1.7 1.2.7-2-1.7-1.2h2.1zM9 2h1v1H9zm1.3 1.7h1v1h-1zm0 2.1h1v1h-1zM9 7.3h1v1H9z',
  TH:`#A13|#F4F5F8:M0 2.7h24v10.6H0z|#224:${M}`,
  LA:`#C12|#026:${Q}|#FFF:M12 5.2a2.8 2.8 0 100 5.6 2.8 2.8 0 000-5.6z`,
  RU:`#FFF|#03A:${M}|#D21:${B}`,
  SG:`#E34|#FFF:${H}M5.6 1.6a2.5 2.5 0 100 4.8 2.1 2.1 0 110-4.8zM7.6 2.4h1v1h-1zm1.5 1h1v1h-1zm-.6 1.6h1v1h-1zm-1.6 0h1v1h-1z`,
  ID:`#C12|#FFF:${H}`,
  PH:`#03A|#C12:${H}|#FFF:M0 0l11 8L0 16z|#FD0:M3.8 6a2 2 0 100 4 2 2 0 000-4z`,
  KH:`#02A|#E02:${Q}|#FFF:M7.5 11V8.5H9V7h1.5L12 5l1.5 2H15v1.5h1.5V11z`,
  JP:'#FFF|#B02:M12 3.5a4.5 4.5 0 100 9 4.5 4.5 0 000-9z',
  KR:'#FFF|#04A:M12 4.2a3.8 3.8 0 100 7.6 3.8 3.8 0 000-7.6z|#C23:M8.2 8a3.8 3.8 0 017.6 0 1.9 1.9 0 01-3.8 0 1.9 1.9 0 00-3.8 0z|#111:M3 2.5h3v1H3zm15 0h3v1h-3zM3 12.5h3v1H3zm15 0h3v1h-3z',
  TW:'#F00|#009:M0 0h12v8H0z|#FFF:M6 1.8a2.2 2.2 0 100 4.4 2.2 2.2 0 000-4.4z',
  BR:'#093|#FD0:M12 2l9.5 6-9.5 6-9.5-6z|#027:M12 4.8a3.2 3.2 0 100 6.4 3.2 3.2 0 000-6.4z|#FFF:M9 7.5h6v1H9z',
  IN:`#F93|#FFF:${M}|#180:${B}|#008:M12 6.2a1.8 1.8 0 100 3.6 1.8 1.8 0 000-3.6z`,
  CH:'#D21|#FFF:M10.2 3h3.6v10h-3.6zM7 6.2h10v3.6H7z',
  PL:`#FFF|#D13:${H}`,
  TR:'#E01|#FFF:M11.6 4.2a3.9 3.9 0 100 7.6 3.1 3.1 0 110-7.6zm3 2.2l.5 1.2h1.3l-1 .8.4 1.2-1.2-.7-1.2.7.4-1.2-1-.8H14z',
};
const SZ = { xs:'w-3.5 h-2.5', sm:'w-4 h-3', md:'w-5 h-3.5', lg:'w-6 h-4' } as const;
const GB: [string, number, string][] = [['#FFF',3.2,D],['#C12',1.4,D],['#FFF',4.6,C],['#C12',2.6,C]];

export const CountryFlagSvg: React.FC<CountryFlagSvgProps> = ({ code, size='sm', className='', decorative=true, label }) => {
  const n = String(code || '').trim().toUpperCase();
  const a = decorative ? { 'aria-hidden': true as const, focusable: false as const } : { role: 'img' as const, 'aria-label': label || n || 'GLOBAL' };
  const raw = F[n];
  let bg = '#06A', b: React.ReactNode;
  if (n==='US'||n==='MY') { bg = '#B23'; b = <><path d="M12 1.4v14.6" stroke="#FFF" strokeWidth="24" strokeDasharray="1.3 1.3" /><rect width="10.8" height="8.8" fill="#236" />{n==='US'?<path d="M1.8 2.4h7.4M1.8 4.6h7.4M1.8 6.8h7.4" stroke="#FFF" strokeWidth="1.1" strokeDasharray="1.1 1.6" />:<path fill="#FC0" d="M5 2a2.5 2.5 0 100 4.8 2 2 0 110-4.8zm2.3 1.4h1.6v1.6H7.3z" />}</>; }
  else if (n==='EU'||n==='HK') { bg = n==='EU'?'#039':'#D21'; b = <circle cx="12" cy="8" r={n==='EU'?4.8:3} fill="none" stroke={n==='EU'?'#FC0':'#FFF'} strokeWidth={n==='EU'?1.4:2.2} strokeDasharray={n==='EU'?'1.15 1.36':'1.9 1.85'} />; }
  else if (n==='GB') { bg = '#026'; b = GB.map(([s,w,d],i)=><path key={i} d={d} stroke={s} strokeWidth={w} />); }
  else if (raw) { const [c,...ps]=raw.split('|'); bg=c; b = ps.map((p,i)=>{const k=p.indexOf(':');return <path key={i} fill={p.slice(0,k)} d={p.slice(k+1)} />;}); }
  else b = <g fill="none" stroke="#E0F2FE" strokeWidth="1.1"><circle cx="12" cy="8" r="5.5" /><ellipse cx="12" cy="8" rx="2.7" ry="5.5" /><path d="M6.5 8h11M7.6 5.2h8.8M7.6 10.8h8.8" /></g>;
  return <svg viewBox="0 0 24 16" className={`inline-block shrink-0 align-middle rounded-[2px] ring-1 ring-slate-900/20 dark:ring-white/30 overflow-hidden ${SZ[size]} ${className}`} {...a}><rect width="24" height="16" fill={bg} />{b}</svg>;
};
export default CountryFlagSvg;
