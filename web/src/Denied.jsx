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
