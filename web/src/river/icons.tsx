import type { ComponentChildren } from 'preact'
const I = ({ children, fill }: { children: ComponentChildren; fill?: boolean }) => (
  <svg viewBox="0 0 20 20" width="20" height="20" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{children}</svg>
)
export const Search = () => <I><circle cx="9" cy="9" r="5.25" /><path d="m13 13 3.5 3.5" /></I>
export const Close = () => <I><path d="m5 5 10 10M15 5 5 15" /></I>
export const Play = () => <I fill><path d="M6.5 4.8v10.4l8.6-5.2-8.6-5.2Z" stroke-width="1" /></I>
export const Pause = () => <I><path d="M7.2 5v10M12.8 5v10" stroke-width="2.4" /></I>
export const Sound = ({ off }: { off?: boolean }) => <I><path d="M4 8v4h2.6L10 14.8V5.2L6.6 8H4Z" />{off ? <path d="m13 8 4 4M17 8l-4 4" /> : <path d="M12.8 7.8a3.2 3.2 0 0 1 0 4.4M14.9 5.7a6.1 6.1 0 0 1 0 8.6" />}</I>
export const Back = () => <I><path d="M12 4.5 6.5 10l5.5 5.5" /></I>
export const Open = () => <I><path d="m6 12 4-4 4 4" /></I>
export const Left = () => <I><path d="M16.500 10h-13M9 4.200 3.200 10 9 15.800" /></I>
export const Right = () => <I><path d="M3.500 10h13M11 4.200l5.800 5.800-5.800 5.800" /></I>
/** An arrow coming down onto a line. Once it has landed, it's a check. */
export const Save = () => <I><g class="down"><path d="M10 2.200v9.600M5.400 7.400 10 12l4.600-4.600" /><path d="M4 16.200h12" /></g><path class="check" pathLength="1" d="m4.200 10.200 3.900 3.900 7.700-8.600" /></I>
