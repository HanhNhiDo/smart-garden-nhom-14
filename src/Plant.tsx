export default function Plant({ variant = 1, hero = false }: { variant?: number; hero?: boolean }) {
  const leaves = variant === 3 ? [0, 1, 2, 3, 4] : [0, 1, 2, 3, 4, 5, 6];
  return <svg className={hero ? 'plant-art hero-art' : 'plant-art'} viewBox="0 0 220 210" fill="none" aria-hidden="true">
    <ellipse cx="110" cy="192" rx="65" ry="9" fill="#143f2d" opacity=".09" />
    {variant === 3 ? leaves.map((n) => <g key={n} transform={`rotate(${(n - 2) * 15} 110 160)`}>
      <path d={`M110 161 Q${82 + n * 4} 90 ${99 + n * 5} ${20 + Math.abs(n - 2) * 13} Q${137 - n * 3} 78 116 163Z`} fill={n % 2 ? '#466b39' : '#77944a'} stroke="#b8c774" strokeWidth="3" />
      <path d={`M113 155 L${101 + n * 5} ${35 + Math.abs(n - 2) * 13}`} stroke="#a0b369" />
    </g>) : <>
      <path d="M110 163 C115 128 100 91 112 37" stroke="#59754c" strokeWidth="3" />
      {leaves.map(n => { const left = n % 2 === 0; const y = 135 - n * 15; return <g key={n}>
        <path d={`M${left ? 110 : 108} ${y + 15} Q${left ? 75 : 147} ${y + 19} ${left ? 57 + n * 2 : 164 - n * 2} ${y - 20} Q${left ? 100 : 117} ${y - 31} ${left ? 110 : 108} ${y + 15}Z`} fill={n % 3 === 0 ? '#8fa75a' : variant === 2 ? '#356d48' : '#54864e'} />
        <path d={`M110 ${y + 14} L${left ? 66 + n * 2 : 155 - n * 2} ${y - 15}`} stroke="#b2c68b" strokeWidth="1" opacity=".65" />
      </g>; })}
      <path d="M111 47 Q91 26 113 12 Q133 34 111 47" fill="#6b9658" />
    </>}
    <path d="M75 153 H145 L136 188 Q110 199 84 188Z" fill={variant === 2 ? '#e6d7bf' : '#bf805e'} />
    <path d="M78 157 H89 L96 192 L84 188Z" fill="#fff" opacity=".13" />
    <rect x="71" y="148" width="78" height="12" rx="4" fill={variant === 2 ? '#ede2d0' : '#cd9473'} />
    <path d="M102 168 H120" stroke={variant === 2 ? '#c1af91' : '#a76a4c'} strokeWidth="2" strokeLinecap="round" />
  </svg>;
}
