const g = (file: string) => `https://fdn2.gsmarena.com/vv/bigpic/${file}`
const press = (hash: string) => `https://api.samsungmobilepress.com/api/v1/file/${hash}`

export const media = {
  products: {
    // ── S Series ──────────────────────────────────────────────
    s8:          g('samsung-galaxy-s8-.jpg'),
    s8Plus:      g('samsung-galaxy-s8-plus-.jpg'),
    s9:          g('samsung-galaxy-s9-.jpg'),
    s9Plus:      g('samsung-galaxy-s9-plus-.jpg'),
    s10e:        g('samsung-galaxy-s10e.jpg'),
    s10:         g('samsung-galaxy-s10-.jpg'),
    s10Plus:     g('samsung-galaxy-s10-plus-new.jpg'),
    s10_5g:      g('samsung-galaxy-s10-5g.jpg'),
    s20:         g('samsung-galaxy-s20-.jpg'),
    s20Plus:     g('samsung-galaxy-s20-plus.jpg'),
    s21:         g('samsung-galaxy-s21-5g-r.jpg'),
    s21Plus:     g('samsung-galaxy-s21-plus-5g-.jpg'),
    s22:         g('samsung-galaxy-s22-5g.jpg'),
    s23:         g('samsung-galaxy-s23-5g.jpg'),
    s23Plus:     g('samsung-galaxy-s23-plus.jpg'),
    s23Ultra:    g('samsung-galaxy-s23-ultra.jpg'),
    s23FE:       g('samsung-galaxy-s23-fe.jpg'),
    s24:         g('samsung-galaxy-s24.jpg'),
    s24Plus:     '/S24+ 256gb-12gb 4000.jpg',
    s24PlusAlt:  '/S24+ 256gb-12gb 5000.jpg',
    s24Ultra:    g('samsung-galaxy-s24-ultra.jpg'),
    s25Ultra:    '/S25 ultra 256gb.jpg',
    s24FE:       g('samsung-galaxy-s24-fe.jpg'),
    // ── Note Series ───────────────────────────────────────────
    note8:       g('samsung-galaxy-note-8-sm-n950.jpg'),
    note9:       g('samsung-galaxy-note9-r1.jpg'),
    note10:      g('samsung-galaxy-note-10-.jpg'),
    note10Plus:  g('samsung-galaxy-note10-plus-.jpg'),
    note20:      g('samsung-galaxy-note20-5g-.jpg'),
    note20Ultra: g('samsung-galaxy-note20-ultra-.jpg'),
    // ── Z Fold Series ─────────────────────────────────────────
    fold3:       g('samsung-galaxy-z-fold3-5g.jpg'),
    fold4:       g('samsung-galaxy-z-fold4.jpg'),
    fold5:       g('samsung-galaxy-z-fold5-5g.jpg'),
    fold6:       g('samsung-galaxy-z-fold6.jpg'),
    fold7:       g('samsung-galaxy-z-fold7.jpg'),
    // ── Z Flip Series ─────────────────────────────────────────
    flip5:       g('samsung-galaxy-z-flip5.jpg'),
    // ── A Series ──────────────────────────────────────────────
    a13:         g('samsung-galaxy-a13.jpg'),
    a55:         g('samsung-galaxy-a55.jpg'),
    a56:         g('samsung-galaxy-a56-.jpg'),
    a54:         press('C2907AEB662CC37258EF4A3858EE940501F8C7F0FCDC923855F3A41D2072324A5BB251A0326CEC9ADD1CFC2AE65D875E098498B35C99406392D30E8F04079247F4BAA96706FA3896BB3218D2429D39BC010C663B0C9BD0C28D3BB8E5163FADE400DA7D60CE006DE6EA867E8F4C54A5E156A579C8ECBCACE58D27D11D43205E7CE568F3FABBB5950AFF612FC419E0CC4D'),
    a34:         press('9B05B1E9A9789364809FD85153267F3E7D112E313F1B86A3D0B035207B2D494442F838E54E6B1641B46D46E50999126758F327A96424584A9881E78DBC5168A71E688A18D08758B5305EF3B73A25E07AD08E0A2A69C68B2084AD074A633069CFB783F8E0DBAD1AB9A15796BD70849303039FB6F989E51B37F27D8D09EBB6109E093EE739B9D7EBB9B83352E2C229BF86'),
    // ── kept for hero / articles ──────────────────────────────
    zFlip5:      g('samsung-galaxy-z-flip5.jpg'),
    s24UltraHero: g('samsung-galaxy-s24-ultra.jpg'),
  },
  videos: {
    s21Plus: '/S21+ 5G 256gb,8gb ram.mp4',
    s22:     '/S22 5G 256gb available in different colors.mp4',
    s23Plus: '/S23+.mp4',
  },
  editorial: {
    devices:    g('samsung-galaxy-s23-5g.jpg'),
    inspection: 'https://images.unsplash.com/photo-1581091226825-a6a2a5aee158?auto=format&fit=crop&w=1400&q=85',
    stock:      'https://images.unsplash.com/photo-1512499617640-c74ae3a79d37?auto=format&fit=crop&w=1400&q=85',
    workspace:  'https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=1400&q=85',
    retail:     'https://images.unsplash.com/photo-1519389950473-47ba0277781c?auto=format&fit=crop&w=1400&q=85',
    closeup:    'https://images.unsplash.com/photo-1598327105666-5b89351aff97?auto=format&fit=crop&w=1400&q=85',
    devicesTwo: g('samsung-galaxy-s24-ultra.jpg'),
    tools:      press('A63CAE3CC394348E7452C1B300829BC2134EFE77BB4899E3523AFBDE92C3C5BCC21C0E248156F4B614B2E15B4541B9B748292BABCEB16668A8C9B386B2254C89FB71F36AFE432FCAB0393084054BD416101EEDB638BA963187363B2D51301B72C7618C7100A1A7F87DE01EACD64E8E6F0E9453574B790BA99A99B01EBA11F864C927154636168AA8439939655ECB72CE'),
    hands:      'https://images.unsplash.com/photo-1517430816045-df4b7de11d1d?auto=format&fit=crop&w=1400&q=85',
  },
  contactSamsung: press('295EC169920D9302D9F45818A63C6808E42CF92AEE0F621C3523A32A7EAD6A0BA78BA547BDA3C9311922D33E00569FA38E07EFA122893F2A04E269C4AA40BA052BB7E7FD621100388BF4C0EE2632DC46A87C73C91F87CA341DE3E52224E04DCAF3106538E23FCE4625CFF4E21043D857FECDE1F60E9C12C3DD4B547BF1E98D2518C93FFE48752EB2AE5DD3091B9EEBA8'),
  fallback: '/samsung-editorial.png',
} as const
