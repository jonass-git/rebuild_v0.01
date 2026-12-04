/**
 * VILLA PINAR — World Bible, Architectural Ledger & Scene Data
 * Scale: 1 unit = 1 meter
 * Origin (0,0,0): Center of the main Living / Kitchen / Corridor threshold
 * Orientation:
 *   North (-Z): Terrace, Swimming Pool, Chill-Out & Pine Forest
 *   South (+Z): Main Entrance Foyer, Garage (5.0 x 6.2m), Bedrooms 2 & 3, South Garden
 *   West  (-X): Living Room (protruding North), Home Office & Garage Wing
 *   East  (+X): Kitchen, Master Suite, W.I.C., Master Bathroom & Bedroom 3
 */

export const TERRAIN_CONFIG = {
  flatRadius: 22.0,
  maxRadius: 175.0,
  baseY: -0.14,
  minHillHeight: 3.0,
  maxHillHeight: 16.0
};

export const WORLD_CONFIG = {
  unit: 1.0,
  eyeHeight: 1.68,
  playerRadius: 0.32,
  walkSpeed: 3.6,
  runSpeed: 6.4,
  defaultFov: 60,
  mobileFov: 64,
  ceilings: {
    mainPavilion: 3.65,
    nightWing: 3.4,
    garage: 3.4
  },
  doorHeight: 2.38
};

/**
 * 10 Authored Scrollytelling Chapters matching the photos and walkthrough video in ./fotos-casa/
 */
export const SCROLL_CHAPTERS = [
  {
    id: 'hero-exterior',
    number: '01',
    eyebrow: 'ARQUITECTURA MEDITERRÁNEA · 220 M²',
    title: 'Villa Pinar — Fachada & Entorno Natural',
    subtitle: 'Hormigón visto tableado, cedro natural y grandes vuelos bajo el pinar',
    description:
      'Concebida como un pabellón horizontal integrado en un bosque de pinos piñoneros, Villa Pinar combina muros de hormigón visto tableado, aleros de acero negro con plafones de cedro y ventanales de suelo a techo de 3,65 m.',
    area: 'Parcela 1.450 m² · 220 m²',
    height: 'Altura libre 3,65 m',
    materials: 'Hormigón · Cedro · Acero',
    photoRef: './fotos-casa/Modern_minimalist_house_exterior_572a690a.jpg',
    photoLabel: 'Perspectiva Exterior Original',
    camera: {
      position: [-7.2, 2.25, -13.6],
      target: [0.6, 1.55, -2.2],
      fov: 58,
      mobile: {
        position: [-8.2, 2.85, -15.4],
        target: [0.4, 1.45, -2.0],
        fov: 64
      }
    }
  },
  {
    id: 'terrace-pool',
    number: '02',
    eyebrow: 'VIDA EXTERIOR · TERRAZA & PISCINA',
    title: 'Terraza de Travertino & Piscina Cristalina',
    subtitle: 'Espejo de agua turquesa, solárium con tumbonas y salón chill-out',
    description:
      'La terraza norte de travertino articula el comedor exterior, el salón chill-out junto a la columna de piedra apilada y una piscina de 6,60 × 3,50 m con peldaños sumergidos e iluminación subacuática.',
    area: 'Terraza & Piscina 115 m²',
    height: 'Vaso 3D · 1,55 m prof.',
    materials: 'Travertino · Agua GLSL · Teca',
    photoRef: './fotos-casa/Architectural_presentation_board…_81658adf.jpg',
    photoLabel: 'Lámina Exterior & Planta',
    camera: {
      position: [7.6, 1.88, -10.8],
      target: [-0.4, 1.25, -3.5],
      fov: 58,
      mobile: {
        position: [8.0, 2.35, -12.0],
        target: [-0.2, 1.25, -3.5],
        fov: 64
      }
    }
  },
  {
    id: 'living-room',
    number: '03',
    eyebrow: 'PABELLÓN DE DÍA · SALÓN PRINCIPAL',
    title: 'Salón con Vigas de Roble & Foseado LED',
    subtitle: 'Amplitud escénica y conexión fluida con la terraza y el pinar',
    description:
      'Al cruzar la gran corredera acristalada se despliega el salón principal: techo de 3,65 m con seis vigas vistas de roble, foseado perimetral cálido, sofá en L de bouclé crema, butacas Jeanneret y muro de hormigón tableado.',
    area: 'Salón & Comedor 48 m²',
    height: 'Techo envigado 3,65 m',
    materials: 'Roble · Bouclé · Hormigón',
    photoRef: './fotos-casa/Modern_minimalist_house_interior…_6c3512f2.jpg',
    photoLabel: 'Interior Salón, Comedor y Cocina',
    camera: {
      position: [-1.85, 1.66, -0.35],
      target: [-5.2, 1.48, -2.35],
      fov: 60,
      mobile: {
        position: [-1.55, 1.7, -0.25],
        target: [-5.2, 1.48, -2.35],
        fov: 65
      }
    }
  },
  {
    id: 'kitchen-dining',
    number: '04',
    eyebrow: 'GASTRONOMÍA & DISEÑO · COCINA Y COMEDOR',
    title: 'Isla en Cascada & Comedor Escultórico',
    subtitle: 'Cuarcita Taj Mahal veteada, nogal americano y luminaria infinita',
    description:
      'El corazón social une la mesa de roble macizo para ocho comensales bajo una lámpara escultórica en bucle infinito con la isla monolítica en cascada de piedra veteada, cuatro taburetes curvos y columnas en negro mate.',
    area: 'Cocina & Isla 22 m²',
    height: 'Techo libre 3,65 m',
    materials: 'Taj Mahal · Nogal · Negro mate',
    photoRef: './fotos-casa/Modern_minimalist_house_interior…_6c3512f2.jpg',
    photoLabel: 'Vista Comedor e Isla de Cocina',
    camera: {
      position: [-3.55, 1.68, 0.25],
      target: [0.75, 1.45, -1.95],
      fov: 60,
      mobile: {
        position: [-3.75, 1.72, 0.35],
        target: [0.75, 1.45, -1.95],
        fov: 65
      }
    }
  },
  {
    id: 'home-office',
    number: '05',
    eyebrow: 'ESTUDIO PRIVADO · DESPACHO',
    title: 'Despacho & Biblioteca Iluminada en Nogal',
    subtitle: 'Estantería de suelo a techo con luz indirecta y vistas al jardín oeste',
    description:
      'Junto al salón se abre el estudio privado, presidido por una librería de nogal de tres cuerpos con iluminación LED en cada balda, escritorio minimalista de roble, sillón giratorio en piel coñac y ventanal al pinar.',
    area: 'Despacho / Estudio 14 m²',
    height: 'Techo libre 3,40 m',
    materials: 'Nogal · Piel coñac · Yute',
    photoRef: './fotos-casa/Modern_minimalist_home_office_in…_0b57e727.jpg',
    photoLabel: 'Despacho Minimalista Original',
    camera: {
      position: [-3.85, 1.56, 0.92],
      target: [-6.35, 1.38, 1.98],
      fov: 64,
      mobile: {
        position: [-3.75, 1.62, 0.92],
        target: [-6.35, 1.38, 1.98],
        fov: 67
      }
    }
  },
  {
    id: 'master-bedroom',
    number: '06',
    eyebrow: 'ALA PRIVADA · SUITE PRINCIPAL & VESTIDOR',
    title: 'Master Suite con Esquina Acristalada y W.I.C.',
    subtitle: 'Despertar frente a la piscina turquesa y el bosque de pinos',
    description:
      'Al final del pasillo arquitectónico se descubre la suite principal: cabecero retroiluminado en estuco a la cal y roble, techo artesonado con luz cálida, vestidor abierto en nogal iluminado (W.I.C.) y doble ventanal en esquina.',
    area: 'Master Suite + W.I.C. 24 m²',
    height: 'Techo artesonado 3,40 m',
    materials: 'Limewash · Lino belga · Roble',
    photoRef: './fotos-casa/Master_bedroom_suite_interior_5c6b2d32.jpg',
    photoLabel: 'Master Bedroom Suite & W.I.C.',
    camera: {
      position: [3.22, 1.56, 0.38],
      target: [4.95, 1.28, -1.55],
      fov: 64,
      mobile: {
        position: [3.22, 1.62, 0.48],
        target: [4.95, 1.28, -1.55],
        fov: 68
      }
    }
  },
  {
    id: 'master-bathroom',
    number: '07',
    eyebrow: 'SPA PRIVADO · BAÑO EN SUITE',
    title: 'Baño Suite con Bañera Exenta & Doble Seno',
    subtitle: 'Travertino excavado, ducha de lluvia y vistas al pinar este',
    description:
      'El baño principal fusiona una encimera suspendida de doble seno tallado en bloque de travertino sobre hormigón tableado, dos grandes espejos negros, bañera exenta ovalada junto al ventanal y cabina de ducha walk-in.',
    area: 'Baño Suite Principal 15 m²',
    height: 'Techo libre 3,40 m',
    materials: 'Travertino · Hormigón · Negro',
    photoRef: './fotos-casa/Master_bathroom_interior_archite…_b9d37403.jpg',
    photoLabel: 'Baño Suite Principal Original',
    camera: {
      position: [7.45, 1.54, 1.32],
      target: [7.28, 1.18, -2.15],
      fov: 61,
      mobile: {
        position: [7.45, 1.58, 1.42],
        target: [7.28, 1.18, -2.15],
        fov: 65
      }
    }
  },
  {
    id: 'guest-bedrooms',
    number: '08',
    eyebrow: 'ZONA DE NOCHE · DORMITORIOS 2 Y 3',
    title: 'Dormitorios de Invitados en Calma Orgánica',
    subtitle: 'Estuco mineral, armarios de roble ocultos y orientación jardín sur',
    description:
      'Los dormitorios secundarios mantienen la serenidad material de la villa: paredes en acabado mineral limewash, carpintería corredera de roble de suelo a techo, ropa de cama en lino lavado y grandes ventanales al jardín sur.',
    area: 'Dormitorios 2 & 3 + Baños 40 m²',
    height: 'Techo con foseado 3,40 m',
    materials: 'Roble · Estuco mineral · Lino',
    photoRef: './fotos-casa/Modern_minimalist_bedroom_interior_b4fa4d2e.jpg',
    photoLabel: 'Dormitorio Minimalista Original',
    camera: {
      position: [0.15, 1.52, 1.62],
      target: [0.35, 1.08, 4.4],
      fov: 64,
      mobile: {
        position: [0.15, 1.58, 1.58],
        target: [0.35, 1.08, 4.4],
        fov: 67
      }
    }
  },
  {
    id: 'garage-foyer',
    number: '09',
    eyebrow: 'INGENIERÍA & DISEÑO · GARAJE & RECIBIDOR',
    title: 'Garaje de Colección con Iluminación Lineal',
    subtitle: 'Hormigón pulido reflectante, cinco líneas LED y doble plaza EV',
    description:
      'El garaje para dos vehículos (5,0 × 6,2 m) eleva el espacio técnico a galería arquitectónica: pavimento de hormigón pulido, cinco líneas LED en techo antracita, ventana apaisada, armarios modulares y cargador eléctrico.',
    area: 'Garaje 31 m² · Recibidor 10 m²',
    height: 'Techo técnico 3,40 m',
    materials: 'Hormigón pulido · Antracita · LED',
    photoRef: './fotos-casa/Modern_minimalist_garage_interior_da611da5.jpg',
    photoLabel: 'Garaje Minimalista Original',
    camera: {
      position: [-5.25, 1.66, 2.95],
      target: [-5.25, 1.05, 8.2],
      fov: 67,
      mobile: {
        position: [-5.25, 1.72, 2.95],
        target: [-5.25, 1.05, 8.2],
        fov: 70
      }
    }
  },
  {
    id: 'finale-interactive',
    number: '10',
    eyebrow: 'EXPERIENCIA COMPLETA · LIBERTAD TOTAL',
    title: 'Explora Villa Pinar Libremente en 3D',
    subtitle: 'Camina en 1ª persona, abre puertas, explora la maqueta Dollhouse o usa el minimapa',
    description:
      'Has recorrido los diez capítulos arquitectónicos de Villa Pinar. Toma ahora el control total: camina libremente con WASD o joystick táctil, abre y cierra puertas, inspecciona la planta en modo Dollhouse o teletranspórtate desde el minimapa.',
    area: '220 m² Construidos · 12 Zonas',
    height: 'Escala Real 1:1 (1 unidad = 1 m)',
    materials: '8 Paletas PBR · 4 Modos de Luz',
    photoRef: './fotos-casa/Modern_house_floor_plan_render_f775c92d.jpg',
    photoLabel: 'Planta General 1:100',
    isFinale: true,
    camera: {
      position: [-8.2, 9.8, -13.2],
      target: [0.5, 1.0, -0.4],
      fov: 56,
      mobile: {
        position: [-9.8, 11.8, -15.2],
        target: [0.5, 0.9, -0.4],
        fov: 62
      }
    }
  }
];

/**
 * Room definitions for Dollhouse floating 3D labels, 2D Minimap, and Guided Tour waypoints
 */
export const ROOMS = [
  {
    id: 'terrace',
    name: 'Terraza & Piscina',
    shortName: 'Terraza',
    area: '115 m²',
    center: [0.5, 0.1, -6.5],
    labelPos: [0.5, 2.2, -6.5],
    spawnPos: [-1.4, 1.68, -6.6],
    spawnLookAt: [0.5, 1.6, -1.5],
    bounds: { minX: -5.8, maxX: 8.6, minZ: -9.6, maxZ: -3.2 }
  },
  {
    id: 'living',
    name: 'Salón & Comedor',
    shortName: 'Salón',
    area: '48 m²',
    center: [-4.2, 0.1, -1.6],
    labelPos: [-4.2, 2.5, -1.6],
    spawnPos: [-4.3, 1.68, -0.35],
    spawnLookAt: [-2.6, 1.6, -3.5],
    bounds: { minX: -7.6, maxX: -0.8, minZ: -3.9, maxZ: 0.6 }
  },
  {
    id: 'kitchen',
    name: 'Cocina con Isla',
    shortName: 'Cocina',
    area: '22 m²',
    center: [1.0, 0.1, -1.4],
    labelPos: [1.0, 2.5, -1.4],
    spawnPos: [-0.75, 1.68, -1.2],
    spawnLookAt: [1.5, 1.5, -1.8],
    bounds: { minX: -0.8, maxX: 2.8, minZ: -3.2, maxZ: 0.5 }
  },
  {
    id: 'office',
    name: 'Despacho / Estudio',
    shortName: 'Despacho',
    area: '14 m²',
    center: [-5.5, 0.1, 1.6],
    labelPos: [-5.5, 2.4, 1.6],
    spawnPos: [-3.95, 1.68, 1.55],
    spawnLookAt: [-6.4, 1.55, 1.8],
    bounds: { minX: -7.6, maxX: -3.2, minZ: 0.6, maxZ: 2.65 }
  },
  {
    id: 'foyer',
    name: 'Recibidor',
    shortName: 'Recib.',
    area: '10 m²',
    center: [-2.3, 0.1, 3.5],
    labelPos: [-2.3, 2.4, 3.5],
    spawnPos: [-2.3, 1.68, 4.3],
    spawnLookAt: [-2.3, 1.6, 0.0],
    bounds: { minX: -2.8, maxX: -1.4, minZ: 1.8, maxZ: 5.2 }
  },
  {
    id: 'garage',
    name: 'Garaje Minimalista',
    shortName: 'Garaje',
    area: '31 m²',
    center: [-5.25, 0.1, 5.75],
    labelPos: [-5.25, 2.4, 5.75],
    spawnPos: [-5.25, 1.68, 3.1],
    spawnLookAt: [-5.25, 1.4, 7.2],
    bounds: { minX: -7.7, maxX: -2.8, minZ: 2.65, maxZ: 8.85 }
  },
  {
    id: 'master-bedroom',
    name: 'Dormitorio Principal',
    shortName: 'Master Suite',
    area: '18 m²',
    center: [4.5, 0.1, -1.4],
    labelPos: [4.5, 2.5, -1.4],
    spawnPos: [4.1, 1.68, 0.45],
    spawnLookAt: [4.3, 1.55, -2.8],
    bounds: { minX: 2.8, maxX: 6.2, minZ: -3.2, maxZ: 0.5 }
  },
  {
    id: 'wic',
    name: 'Vestidor (W.I.C.)',
    shortName: 'Vestidor',
    area: '6 m²',
    center: [4.6, 0.1, 1.15],
    labelPos: [4.6, 2.3, 1.15],
    spawnPos: [3.6, 1.68, 1.15],
    spawnLookAt: [5.4, 1.55, 1.15],
    bounds: { minX: 3.3, maxX: 6.2, minZ: 0.5, maxZ: 1.8 }
  },
  {
    id: 'master-bath',
    name: 'Baño Suite Principal',
    shortName: 'Baño Suite',
    area: '15 m²',
    center: [7.4, 0.1, -0.7],
    labelPos: [7.4, 2.5, -0.7],
    spawnPos: [7.4, 1.68, 1.25],
    spawnLookAt: [7.3, 1.35, -2.2],
    bounds: { minX: 6.2, maxX: 8.6, minZ: -3.2, maxZ: 1.8 }
  },
  {
    id: 'bedroom-2',
    name: 'Dormitorio 2',
    shortName: 'Dorm. 2',
    area: '15 m²',
    center: [0.2, 0.1, 3.5],
    labelPos: [0.2, 2.4, 3.5],
    spawnPos: [0.15, 1.68, 2.2],
    spawnLookAt: [0.2, 1.45, 4.8],
    bounds: { minX: -1.4, maxX: 1.8, minZ: 1.8, maxZ: 5.2 }
  },
  {
    id: 'bathrooms-2-3',
    name: 'Baños 2 y 3',
    shortName: 'Baños 2-3',
    area: '10 m²',
    center: [3.2, 0.1, 3.5],
    labelPos: [3.2, 2.4, 3.5],
    spawnPos: [3.2, 1.68, 2.3],
    spawnLookAt: [3.2, 1.5, 4.5],
    bounds: { minX: 1.8, maxX: 4.6, minZ: 1.8, maxZ: 5.2 }
  },
  {
    id: 'bedroom-3',
    name: 'Dormitorio 3',
    shortName: 'Dorm. 3',
    area: '15 m²',
    center: [6.6, 0.1, 3.5],
    labelPos: [6.6, 2.4, 3.5],
    spawnPos: [5.6, 1.68, 2.3],
    spawnLookAt: [6.6, 1.5, 4.6],
    bounds: { minX: 4.6, maxX: 8.6, minZ: 1.8, maxZ: 5.2 }
  }
];

/**
 * 8 Interior & Architectural Material Palettes (used to drive both base colors & procedural PBR maps)
 */
export const MATERIAL_PALETTES = {
  moderno: {
    id: 'moderno',
    name: 'Moderno Original',
    badge: 'Roble · Hormigón · Taj Mahal',
    woodBase: '#c0905e',
    woodDark: '#6b472a',
    beamColor: '#aa7c4e',
    wallColor: '#eee9e0',
    limewashColor: '#e2dbd0',
    concreteBase: '#9e9a94',
    marbleBase: '#f3ede2',
    marbleVein: '#8c7e6d',
    travertineBase: '#dfd4c2',
    sofaColor: '#f2ede3',
    accentFabric: '#c9b9a3',
    leatherColor: '#a25930',
    cabinetDark: '#1c1d20',
    metalFrame: '#17181b',
    rugColor: '#cfc3b0'
  },
  escandinavo: {
    id: 'escandinavo',
    name: 'Escandinavo',
    badge: 'Abedul Nórdico · Caliza Blanca · Lino',
    woodBase: '#e3d3ba',
    woodDark: '#b29a7c',
    beamColor: '#dcc9ad',
    wallColor: '#f8f7f4',
    limewashColor: '#f0eee8',
    concreteBase: '#c2c0ba',
    marbleBase: '#fbfbf9',
    marbleVein: '#aeb4bc',
    travertineBase: '#efeae2',
    sofaColor: '#f8f7f3',
    accentFabric: '#dedad2',
    leatherColor: '#c08b61',
    cabinetDark: '#363b40',
    metalFrame: '#2a2e33',
    rugColor: '#e4ddd2'
  },
  warmLuxury: {
    id: 'warmLuxury',
    name: 'Warm Luxury',
    badge: 'Nogal Ahumado · Bronce · Emperador',
    woodBase: '#7c5132',
    woodDark: '#432815',
    beamColor: '#694226',
    wallColor: '#e3d8c7',
    limewashColor: '#d2c3af',
    concreteBase: '#857f77',
    marbleBase: '#2d2622',
    marbleVein: '#d4a66a',
    travertineBase: '#cdbd9f',
    sofaColor: '#e9dfd0',
    accentFabric: '#a88c6f',
    leatherColor: '#7a3b1e',
    cabinetDark: '#141210',
    metalFrame: '#2b221a',
    rugColor: '#b7a389'
  },
  japandi: {
    id: 'japandi',
    name: 'Japandi',
    badge: 'Roble Pálido · Lino Orgánico · Yeso Cálido',
    woodBase: '#d8c5aa',
    woodDark: '#a89276',
    beamColor: '#cbb698',
    wallColor: '#f4efe6',
    limewashColor: '#eae3d6',
    concreteBase: '#c8c0b4',
    marbleBase: '#f4efe7',
    marbleVein: '#b5ab9c',
    travertineBase: '#e4dacb',
    sofaColor: '#f2ece1',
    accentFabric: '#c8bfb0',
    leatherColor: '#9b7251',
    cabinetDark: '#2c2926',
    metalFrame: '#252320',
    rugColor: '#d6ccb8'
  },
  industrial: {
    id: 'industrial',
    name: 'Industrial',
    badge: 'Hormigón Pulido · Acero Cepillado · Cuero',
    woodBase: '#8e8a84',
    woodDark: '#5b4b3c',
    beamColor: '#8d6c4d',
    wallColor: '#b8b6b2',
    limewashColor: '#c9c6c0',
    concreteBase: '#7b7d80',
    marbleBase: '#e5e2dc',
    marbleVein: '#6d6b68',
    travertineBase: '#b7b2a8',
    sofaColor: '#76492d',
    accentFabric: '#5e3b24',
    leatherColor: '#6f3e21',
    cabinetDark: '#474c52',
    metalFrame: '#2f343a',
    rugColor: '#958f86'
  },
  mediterraneo: {
    id: 'mediterraneo',
    name: 'Mediterráneo',
    badge: 'Cal Blanca · Travertino Dorado · Haya',
    woodBase: '#caa074',
    woodDark: '#8f643e',
    beamColor: '#b98d5f',
    wallColor: '#faf6ee',
    limewashColor: '#f2eadc',
    concreteBase: '#dfd5c6',
    marbleBase: '#e6d8c0',
    marbleVein: '#b79f7d',
    travertineBase: '#e8dbc4',
    sofaColor: '#f8f3e8',
    accentFabric: '#d6c4ab',
    leatherColor: '#a86439',
    cabinetDark: '#2f2b27',
    metalFrame: '#2a2622',
    rugColor: '#dfd1ba'
  },
  darkLuxury: {
    id: 'darkLuxury',
    name: 'Dark Luxury',
    badge: 'Mármol Negro · Piedra Carbón · Latón',
    woodBase: '#5d3e28',
    woodDark: '#352114',
    beamColor: '#4e3320',
    wallColor: '#6f6d6a',
    limewashColor: '#5c5a57',
    concreteBase: '#535458',
    marbleBase: '#201e1c',
    marbleVein: '#c99e63',
    travertineBase: '#9e9282',
    sofaColor: '#d9d0c4',
    accentFabric: '#877a6b',
    leatherColor: '#5c2d17',
    cabinetDark: '#2a292b',
    metalFrame: '#322b23',
    rugColor: '#8d8376'
  },
  midCentury: {
    id: 'midCentury',
    name: 'Mid-Century',
    badge: 'Haya Cálida · Cuero Vintage · Lino Tostado',
    woodBase: '#b87644',
    woodDark: '#7b4622',
    beamColor: '#a66538',
    wallColor: '#efe7da',
    limewashColor: '#e4d9c7',
    concreteBase: '#aba296',
    marbleBase: '#f3ece0',
    marbleVein: '#9d886f',
    travertineBase: '#dfd1ba',
    sofaColor: '#dfd2bc',
    accentFabric: '#b88d61',
    leatherColor: '#9c4c22',
    cabinetDark: '#24201c',
    metalFrame: '#1d1b18',
    rugColor: '#c9b497'
  }
};

/**
 * 4 Time-of-Day & Atmospheric Lighting States
 */
export const LIGHTING_PRESETS = {
  morning: {
    id: 'morning',
    name: 'Mañana',
    sunPosition: [36, 20, -24],
    sunColor: '#fff0d4',
    sunIntensity: 2.7,
    ambientColor: '#d9e8f8',
    ambientIntensity: 0.65,
    hemiSky: '#b7d9ff',
    hemiGround: '#9b8e7e',
    hemiIntensity: 0.78,
    skyZenith: '#2864aa',
    skyHorizon: '#cfe5f8',
    skySunGlow: '#ffe2b0',
    fogColor: '#d8e6f1',
    fogDensity: 0.0038,
    exposure: 1.00,
    envIntensity: 0.48,
    interiorLights: 0.25,
    coveEmissive: 0.4,
    poolLightIntensity: 0.15,
    nightFactor: 0.0,
    sky: { turbidity: 3.2, rayleigh: 1.45, mieCoefficient: 0.004, mieDirectionalG: 0.82 }
  },
  noon: {
    id: 'noon',
    name: 'Mediodía',
    sunPosition: [14, 48, -16],
    sunColor: '#fffcf5',
    sunIntensity: 3.3,
    ambientColor: '#eef6ff',
    ambientIntensity: 0.58,
    hemiSky: '#8ec5ff',
    hemiGround: '#b5a795',
    hemiIntensity: 0.72,
    skyZenith: '#18549c',
    skyHorizon: '#b9def9',
    skySunGlow: '#ffffff',
    fogColor: '#d9ecf8',
    fogDensity: 0.003,
    exposure: 0.98,
    envIntensity: 0.44,
    interiorLights: 0.14,
    coveEmissive: 0.22,
    poolLightIntensity: 0.0,
    nightFactor: 0.0,
    sky: { turbidity: 2.0, rayleigh: 0.85, mieCoefficient: 0.0025, mieDirectionalG: 0.78 }
  },
  sunset: {
    id: 'sunset',
    name: 'Atardecer Dorado',
    sunPosition: [-42, 11.5, -22],
    sunColor: '#ffa14a',
    sunIntensity: 2.55,
    ambientColor: '#f2ccb6',
    ambientIntensity: 0.46,
    hemiSky: '#e8986b',
    hemiGround: '#59473a',
    hemiIntensity: 0.66,
    skyZenith: '#2a395c',
    skyHorizon: '#f2a163',
    skySunGlow: '#ffc270',
    fogColor: '#dfb494',
    fogDensity: 0.0046,
    exposure: 0.98,
    envIntensity: 0.46,
    interiorLights: 0.92,
    coveEmissive: 1.25,
    poolLightIntensity: 0.95,
    nightFactor: 0.3,
    sky: { turbidity: 8.5, rayleigh: 2.85, mieCoefficient: 0.0085, mieDirectionalG: 0.88 }
  },
  night: {
    id: 'night',
    name: 'Noche',
    sunPosition: [-20, 28, -30],
    sunColor: '#6f8fc4',
    sunIntensity: 0.42,
    ambientColor: '#1b263b',
    ambientIntensity: 0.22,
    hemiSky: '#1c2c4c',
    hemiGround: '#151311',
    hemiIntensity: 0.28,
    skyZenith: '#050a14',
    skyHorizon: '#16243d',
    skySunGlow: '#3c537a',
    fogColor: '#0e1726',
    fogDensity: 0.0058,
    exposure: 0.96,
    envIntensity: 0.24,
    interiorLights: 1.55,
    coveEmissive: 1.95,
    poolLightIntensity: 2.4,
    nightFactor: 1.0,
    sky: { turbidity: 1.8, rayleigh: 0.25, mieCoefficient: 0.002, mieDirectionalG: 0.72 }
  }
};
