// What everyone without an admin sign-in or a valid teacher link sees.
export function Denied({ children }) {
  return (
    <div className="denied" role="main">
      <div style={{ textAlign: 'center' }}>
        <div>دسترسی ندارید.</div>
        {children}
      </div>
    </div>
  );
}

// The request never reached the server: the link may be fine, so do not say "no access".
export const isOffline = (error) => /fetch|network|load failed/i.test(error?.message || '');

export function Offline() {
  return (
    <div className="denied" role="main">
      <div style={{ textAlign: 'center' }}>
        <div>ارتباط با سرور برقرار نشد. انترنت را بررسی کنید.</div>
        <button type="button" className="btn sm" style={{ marginTop: 12 }} onClick={() => window.location.reload()}>تلاش دوباره</button>
      </div>
    </div>
  );
}
