// Alzado axonométrico del encabezado. Los módulos del edificio comparten ejes y losas.
export default function Building() {
  const list = (n: number) => Array.from({ length: n }, (_, i) => i)
  function facade(width: number, floors: number, shade: boolean) {
    const w = 34 * width
    return (
      <g stroke="#477e88" strokeWidth=".8">
        <rect width={w} height={floors * 27} fill={shade ? '#cee4e8' : '#eef7f8'} />
        {list(floors).map((i) => (
          <g key={i} transform={'translate(0 ' + i * 27 + ')'}>
            {list(width).map((j) => (
              <g key={j} transform={'translate(' + 34 * j + ' 0)'}>
                <rect x={3} y={3} width={27} height={21} fill={shade ? '#a8cbd2' : '#d2e7ea'} />
                <path d="M5 24V5H30M19 4V24M21 4V24M12 4V24M6 8H30" />
                {(j % 3 !== 1 || !shade) && (
                  <>
                    <path fill="#e0eff1" fillOpacity=".72" d="M0 16H34V25H0Z" />
                    <path d="M0 17H34M8 17V25M17 17V25M26 17V25" />
                  </>
                )}
              </g>
            ))}
            <rect y={24} x={-1} width={w + 2} height={3} fill="#f6fbfc" />
          </g>
        ))}
        <path d={'M-1 0v-6h' + (w + 2) + 'v6Z'} fill="#e1eff1" />
      </g>
    )
  }
  function block(n: number, k: number, h: number) {
    return (
      <g>
        <path
          d={
            'M0 -6l' +
            -34 * n +
            ' ' +
            10.2 * n +
            'l' +
            34 * k +
            ' ' +
            k * 10.2 +
            'l' +
            34 * n +
            ' ' +
            -n * 10.2 +
            'Z'
          }
          fill="#b5d3da"
          stroke="#437781"
        />
        <g transform="matrix(-1 .30 0 1 0 0)">{facade(n, h, false)}</g>
        <g transform="matrix(1 .30 0 1 0 0)">{facade(k, h, true)}</g>
      </g>
    )
  }
  return (
    <svg className="building" aria-hidden viewBox="0 0 580 185" fill="none">
      <defs>
        <pattern id="grid" width="16" height="16" patternUnits="userSpaceOnUse">
          <path d="M0 16V0H16" stroke="#548391" strokeWidth=".45" opacity=".45" />
        </pattern>
        <linearGradient id="fade">
          <stop stopColor="black" />
          <stop offset=".48" stopColor="white" />
        </linearGradient>
        <mask id="mask">
          <rect width="580" height="185" fill="url(#fade)" />
        </mask>
      </defs>
      <g mask="url(#mask)">
        <rect width="580" height="185" fill="url(#grid)" />
        <g stroke="#63919a" strokeWidth=".8">
          <path
            d="M14 128 466 -8M150 178 583 48M78 44 571 192M257 -5 571 89M314 5V180M505 -10V185M160 82V184M454 -3V183"
            strokeDasharray="5 3"
          />
          <path d="M35 83 300 3M167 100V184M130 103 250 67M138 105l8 -12M205 85l8 -13M175 154l-12 4M185 66v120M197 159l-12 4M505 22l64 20M538 27v162M544 39l-12 -6M544 63l-12 -6M544 91l-12 -6" />
          <circle cx="117" cy="107" r="7" />
          <circle cx="184" cy="54" r="7" />
          <circle cx="505" cy="16" r="7" />
        </g>
        <g fill="#427884" fontSize="8">
          <text x="114.5" y="110">
            B
          </text>
          <text x="181" y="57">
            C
          </text>
          <text x="502" y="19">
            3
          </text>
          <text x="149" y="91" transform="rotate(-17 149 91)">
            3.600
          </text>
        </g>
        <g transform="translate(457 44)">{block(3, 4, 5)}</g>
        <g transform="translate(355 12)">{block(4, 3, 7)}</g>
        <g transform="translate(422 88)">{block(2, 4, 4)}</g>
        <g transform="translate(255 107)">{block(3, 3, 3)}</g>
        <path
          stroke="#427884"
          strokeWidth=".6"
          d="M130 74 457 -24M191 -40 583 78M452 3V185M221 4V181M144 111V180M346 -2V187M98 178 533 47"
        />
      </g>
    </svg>
  )
}
