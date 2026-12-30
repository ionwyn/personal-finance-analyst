/**
 * Always checks that the database is the one it says it is. The driver does this today for
 * `sslmode=require` as well, but warns on every start that a later version won't.
 */
export function checkedConnection(url: string | undefined): string | undefined {
  // Someone who asks for the looser rules of Postgres's own tools gets them.
  if (!url || /[?&]uselibpqcompat=true(&|$)/.test(url)) return url;
  return url.replace(/([?&]sslmode=)(prefer|require|verify-ca)(?=&|$)/, "$1verify-full");
}
