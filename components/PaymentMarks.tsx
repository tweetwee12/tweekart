// Accepted-payment logos rendered as inline SVG / styled marks on white tiles.
// No hosted images — these never 404 and stay crisp at any size. Each tile
// carries an aria-label so the row is meaningful to screen readers.

function Tile({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <span
      role="img"
      aria-label={label}
      className="inline-flex h-6 min-w-[40px] items-center justify-center rounded-[4px] bg-white px-2 shadow-sm"
    >
      {children}
    </span>
  );
}

export function PaymentMarks() {
  return (
    <ul className="flex flex-wrap items-center gap-2" aria-label="Accepted payment methods">
      <li>
        <Tile label="Visa">
          <span className="font-display text-[12px] font-extrabold italic tracking-tight text-[#1A1F71]">
            VISA
          </span>
        </Tile>
      </li>
      <li>
        <Tile label="Mastercard">
          <svg width="30" height="18" viewBox="0 0 30 18" aria-hidden="true">
            <circle cx="12" cy="9" r="7" fill="#EB001B" />
            <circle cx="18" cy="9" r="7" fill="#F79E1B" />
            <path
              d="M15 3.9a7 7 0 0 1 0 10.2 7 7 0 0 1 0-10.2z"
              fill="#FF5F00"
            />
          </svg>
        </Tile>
      </li>
      <li>
        <Tile label="RuPay">
          <span className="text-[12px] font-extrabold tracking-tight">
            <span className="text-[#1A237E]">Ru</span>
            <span className="text-[#E5511E]">Pay</span>
          </span>
        </Tile>
      </li>
      <li>
        <Tile label="UPI">
          <span className="text-[12px] font-extrabold tracking-tight">
            <span className="text-[#0B7A3B]">U</span>
            <span className="text-[#E5511E]">P</span>
            <span className="text-[#0B7A3B]">I</span>
          </span>
        </Tile>
      </li>
    </ul>
  );
}
