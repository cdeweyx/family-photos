import type { ComponentChildren } from 'preact'
const I = ({ children, fill }: { children: ComponentChildren; fill?: boolean }) => (
  <svg viewBox="0 0 20 20" width="20" height="20" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{children}</svg>
)
export const Search = () => <I><circle cx="9" cy="9" r="5.25" /><path d="m13 13 3.5 3.5" /></I>
export const Close = () => <I><path d="m5 5 10 10M15 5 5 15" /></I>
export const Heart = ({ on }: { on?: boolean }) => <I fill={on}><path d="M10 16.2S3.5 12.4 3.5 7.9A3.4 3.4 0 0 1 10 6.4a3.4 3.4 0 0 1 6.5 1.5c0 4.5-6.5 8.3-6.5 8.3Z" /></I>
export const Info = () => <I><circle cx="10" cy="10" r="6.75" /><path d="M10 9.2v4M10 6.7v.1" /></I>
export const Play = () => <I fill><path d="M6.5 4.8v10.4l8.6-5.2-8.6-5.2Z" stroke-width="1" /></I>
export const Pause = () => <I><path d="M7.2 5v10M12.8 5v10" stroke-width="2.4" /></I>
export const Sound = ({ off }: { off?: boolean }) => <I><path d="M4 8v4h2.6L10 14.8V5.2L6.6 8H4Z" />{off ? <path d="m13 8 4 4M17 8l-4 4" /> : <path d="M12.8 7.8a3.2 3.2 0 0 1 0 4.4M14.9 5.7a6.1 6.1 0 0 1 0 8.6" />}</I>
export const Compare = () => <I><rect x="3.5" y="4.5" width="13" height="11" rx="1.5" /><path d="M10 3v14" /><path d="M10 4.5h5a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-5Z" fill="currentColor" stroke="none" opacity=".45" /></I>
export const Back = () => <I><path d="M12 4.5 6.5 10l5.5 5.5" /></I>
export const Dots = () => <I fill><circle cx="4.8" cy="10" r=".9" /><circle cx="10" cy="10" r=".9" /><circle cx="15.2" cy="10" r=".9" /></I>
