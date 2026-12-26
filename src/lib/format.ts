const n = new Intl.NumberFormat("vi-VN");
export const points = (x: number) => n.format(x);
export const seconds = (ms: number) => (ms / 1000).toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const clockText = (ms: number) => String(Math.ceil(ms / 1000));
export const isUuid = (s: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
