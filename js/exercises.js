// Biblioteca de ejercicios por grupo muscular (imágenes 3D en assets/ejercicios/<id>.webp,
// video en loop por grupo en assets/ejercicios/grupo-<grupo>.mp4)
import { modal, esc, icon, $ } from "./ui.js";

export const GROUPS = [
  { id: "pecho", name: "Pecho" },
  { id: "espalda", name: "Espalda" },
  { id: "pierna", name: "Pierna" },
  { id: "gluteo", name: "Glúteo" },
  { id: "hombro", name: "Hombro" },
  { id: "biceps", name: "Bíceps" },
  { id: "triceps", name: "Tríceps" },
  { id: "abdomen", name: "Abdomen" },
];

// m: músculos · eq: equipo · steps: ejecución · tips: consejos · alias: otros nombres (para reconocerlos en rutinas)
// who/pose: descripción en inglés usada para generar la imagen 3D
export const EXERCISES = [
  // ---------- PECHO ----------
  { id: "press-banca", g: "pecho", name: "Press de banca con barra", m: "Pectoral mayor, deltoide anterior, tríceps", eq: "Barra y banco plano",
    steps: ["Acuéstate en el banco con los ojos bajo la barra y los pies firmes en el piso.", "Toma la barra un poco más abierto que tus hombros.", "Baja controlado hasta la mitad del pecho con los codos a ~45°.", "Empuja hacia arriba hasta extender los brazos sin bloquear."],
    tips: "Mantén las escápulas juntas y la espalda baja con su arco natural.", alias: ["press banca", "bench press", "press plano"],
    who: "man", pose: "LYING FLAT ON HIS BACK on a horizontal flat weight bench, feet on the floor, pressing a loaded olympic barbell with straight arms above his chest, bar rack behind his head" },
  { id: "press-inclinado-mancuernas", g: "pecho", name: "Press inclinado con mancuernas", m: "Pectoral superior, deltoide anterior", eq: "Mancuernas y banco inclinado",
    steps: ["Ajusta el banco a 30–45°.", "Sube las mancuernas a la altura del pecho con las palmas al frente.", "Empuja hacia arriba juntándolas ligeramente.", "Baja lento hasta sentir estiramiento en el pecho."],
    tips: "No subas el banco de más: arriba de 45° trabaja más el hombro.", alias: ["press inclinado", "inclinado mancuerna"],
    who: "man", pose: "lying back on an INCLINED bench set at 40 degrees, pressing two heavy dumbbells straight up above his upper chest, feet on the floor" },
  { id: "aperturas-mancuernas", g: "pecho", name: "Aperturas con mancuernas", m: "Pectoral mayor", eq: "Mancuernas y banco plano",
    steps: ["Acostado, sube las mancuernas sobre el pecho con codos ligeramente flexionados.", "Abre los brazos en arco hasta la altura del pecho.", "Regresa juntando las mancuernas como si abrazaras un barril."],
    tips: "Mantén la misma flexión de codo todo el movimiento.", alias: ["aperturas", "flyes", "fly"],
    who: "man", pose: "LYING FLAT ON HIS BACK on a flat bench, arms opened wide out to the sides in a chest fly with slightly bent elbows, holding a dumbbell in each hand at chest height" },
  { id: "fondos-pecho", g: "pecho", name: "Fondos en paralelas (pecho)", m: "Pectoral inferior, tríceps", eq: "Barras paralelas",
    steps: ["Sujétate de las paralelas con los brazos extendidos.", "Inclina el torso hacia adelante.", "Baja doblando los codos hasta ~90°.", "Empuja hasta extender los brazos."],
    tips: "Más inclinación = más pecho; torso recto = más tríceps.", alias: ["fondos", "dips"],
    who: "man", pose: "supporting his body on parallel dip bars, torso leaning forward, elbows bent at 90 degrees, legs bent behind him, feet off the ground" },
  { id: "cruce-poleas", g: "pecho", name: "Cruce de poleas", m: "Pectoral mayor (fibras medias e inferiores)", eq: "Máquina de poleas",
    steps: ["Toma las poleas altas y da un paso al frente.", "Con el torso un poco inclinado, junta las manos al frente y abajo.", "Regresa controlado abriendo los brazos."],
    tips: "Aprieta el pecho 1 segundo al juntar las manos.", alias: ["crossover", "cruces", "poleas pecho"],
    who: "man", pose: "standing in the middle of a cable crossover machine, one foot forward, torso slightly leaning forward, both hands brought together in front of his lower chest holding the cable handles" },
  { id: "lagartijas", g: "pecho", name: "Lagartijas", m: "Pectoral, tríceps, core", eq: "Peso corporal",
    steps: ["Manos un poco más abiertas que los hombros, cuerpo en línea recta.", "Baja el pecho casi al piso.", "Empuja hasta extender los brazos."],
    tips: "Aprieta abdomen y glúteos para no arquear la espalda.", alias: ["push up", "flexiones", "pushups"],
    who: "man", pose: "in a push-up position on the floor, body in a straight plank line, chest lowered close to the floor, hands under shoulders" },

  // ---------- ESPALDA ----------
  { id: "dominadas", g: "espalda", name: "Dominadas", m: "Dorsal ancho, bíceps, romboides", eq: "Barra fija",
    steps: ["Cuélgate con agarre prono un poco más abierto que los hombros.", "Sube llevando el pecho hacia la barra.", "Baja controlado hasta extender los brazos."],
    tips: "Inicia el movimiento bajando las escápulas, no jalando con los brazos.", alias: ["pull up", "dominada"],
    who: "man", pose: "hanging from a high pull-up bar with an overhand wide grip, pulling himself up so his chin is above the bar, legs crossed behind him, seen from behind showing his wide back" },
  { id: "jalon-pecho", g: "espalda", name: "Jalón al pecho", m: "Dorsal ancho, redondo mayor", eq: "Máquina de jalón",
    steps: ["Siéntate y asegura las piernas bajo los rodillos.", "Toma la barra abierto.", "Jala la barra hacia la parte alta del pecho.", "Regresa lento estirando la espalda."],
    tips: "No te balancees hacia atrás; inclínate apenas.", alias: ["jalon", "lat pulldown", "jalón"],
    who: "man", pose: "seated at a lat pulldown machine, thighs under the pads, pulling a long wide bar down to his upper chest, elbows down and back" },
  { id: "remo-barra", g: "espalda", name: "Remo con barra", m: "Dorsal, romboides, trapecio medio", eq: "Barra",
    steps: ["De pie, inclina el torso a ~45° con la espalda recta.", "Jala la barra hacia el ombligo.", "Baja controlado."],
    tips: "Mantén la espalda neutra; no redondees la zona lumbar.", alias: ["remo", "barbell row"],
    who: "man", pose: "standing bent over at the hips with a flat back at 45 degrees, knees slightly bent, rowing a loaded barbell up to his belly" },
  { id: "remo-mancuerna", g: "espalda", name: "Remo con mancuerna a una mano", m: "Dorsal, romboides", eq: "Mancuerna y banco",
    steps: ["Apoya rodilla y mano del mismo lado en el banco.", "Con la otra mano jala la mancuerna hacia la cadera.", "Baja estirando completamente."],
    tips: "Lleva el codo hacia atrás, pegado al cuerpo.", alias: ["remo mancuerna", "remo unilateral"],
    who: "man", pose: "one knee and one hand resting on a flat bench, back flat and horizontal, rowing a heavy dumbbell with the other arm up to his hip" },
  { id: "remo-polea", g: "espalda", name: "Remo sentado en polea", m: "Dorsal, romboides, trapecio", eq: "Polea baja",
    steps: ["Siéntate con los pies apoyados y rodillas ligeramente flexionadas.", "Jala el agarre hacia el abdomen.", "Regresa estirando sin redondear la espalda."],
    tips: "Saca el pecho y junta las escápulas al final.", alias: ["remo sentado", "seated row", "remo en polea"],
    who: "man", pose: "seated on a low cable row machine, feet on the foot plates, torso upright, pulling a V-handle to his abdomen" },
  { id: "peso-muerto", g: "espalda", name: "Peso muerto", m: "Espalda baja, glúteos, femorales, trapecio", eq: "Barra",
    steps: ["Pies a la anchura de cadera, barra sobre la mitad del pie.", "Toma la barra con la espalda recta.", "Empuja el piso y extiende cadera y rodillas.", "Baja la barra pegada a las piernas."],
    tips: "La barra siempre pegada al cuerpo y la espalda neutra.", alias: ["deadlift", "peso muerto convencional"],
    who: "man", pose: "standing upright at the top of a deadlift, holding a heavily loaded barbell at thigh level with straight arms, chest up, shoulders back" },

  // ---------- PIERNA ----------
  { id: "sentadilla", g: "pierna", name: "Sentadilla con barra", m: "Cuádriceps, glúteos, aductores", eq: "Barra y rack",
    steps: ["Barra sobre los trapecios, pies a la anchura de hombros.", "Baja como si te sentaras atrás, rodillas en dirección de los pies.", "Llega al menos a muslos paralelos al piso.", "Sube empujando con todo el pie."],
    tips: "Pecho arriba y rodillas sin colapsar hacia adentro.", alias: ["squat", "sentadilla trasera", "sentadillas"],
    who: "man", pose: "in a deep barbell back squat, loaded barbell resting on his upper back, thighs parallel to the floor, chest up, feet shoulder width" },
  { id: "prensa", g: "pierna", name: "Prensa de pierna", m: "Cuádriceps, glúteos", eq: "Máquina de prensa",
    steps: ["Siéntate con la espalda pegada al respaldo y pies a la anchura de hombros.", "Libera el seguro y baja la plataforma.", "Empuja sin bloquear las rodillas."],
    tips: "No despegues la espalda baja del respaldo.", alias: ["leg press", "prensa 45"],
    who: "man", pose: "seated in a 45-degree leg press machine, back against the backrest, knees bent pushing the loaded platform with his feet" },
  { id: "extension-cuadriceps", g: "pierna", name: "Extensión de cuádriceps", m: "Cuádriceps", eq: "Máquina de extensión",
    steps: ["Siéntate con el rodillo sobre los tobillos.", "Extiende las piernas por completo.", "Baja lento."],
    tips: "Haz una pausa de 1 segundo arriba.", alias: ["extensiones", "leg extension", "extension de pierna"],
    who: "man", pose: "seated on a leg extension machine, legs fully extended straight forward lifting the padded roller with his shins" },
  { id: "curl-femoral", g: "pierna", name: "Curl femoral acostado", m: "Isquiotibiales (femorales)", eq: "Máquina de femoral",
    steps: ["Acuéstate boca abajo con el rodillo sobre los tobillos.", "Flexiona las rodillas llevando los talones al glúteo.", "Regresa controlado."],
    tips: "No levantes la cadera del banco.", alias: ["femoral", "leg curl", "curl de pierna"],
    who: "man", pose: "LYING FACE DOWN on a prone leg curl machine, knees bent at 90 degrees curling the padded roller up with his heels" },
  { id: "zancadas", g: "pierna", name: "Zancadas con mancuernas", m: "Cuádriceps, glúteos", eq: "Mancuernas",
    steps: ["De pie con una mancuerna en cada mano.", "Da un paso largo al frente y baja hasta que ambas rodillas formen 90°.", "Empuja con la pierna de adelante para regresar."],
    tips: "Torso recto; la rodilla de atrás casi toca el piso.", alias: ["lunges", "desplantes", "zancada"],
    who: "woman", pose: "athletic woman in a forward lunge, front knee bent at 90 degrees, back knee close to the floor, holding a dumbbell in each hand at her sides" },
  { id: "pantorrilla", g: "pierna", name: "Elevación de talones (pantorrilla)", m: "Gemelos, sóleo", eq: "Máquina o escalón",
    steps: ["Coloca la punta de los pies en el borde.", "Sube sobre las puntas lo más alto posible.", "Baja lento hasta estirar."],
    tips: "Rango completo y pausa arriba.", alias: ["pantorrillas", "calf raise", "gemelos"],
    who: "man", pose: "standing on a calf raise machine with shoulder pads, balls of his feet on the edge of the platform, heels raised high on his toes" },

  // ---------- GLÚTEO ----------
  { id: "hip-thrust", g: "gluteo", name: "Hip thrust con barra", m: "Glúteo mayor", eq: "Barra y banco",
    steps: ["Apoya la parte alta de la espalda en el banco y la barra sobre la cadera.", "Pies firmes, rodillas a 90° arriba.", "Sube la cadera hasta alinear rodillas, cadera y hombros.", "Aprieta el glúteo y baja."],
    tips: "Mentón hacia el pecho y no arquees la espalda baja.", alias: ["hip thrust", "empuje de cadera", "puente con barra"],
    who: "woman", pose: "athletic woman doing a barbell hip thrust: upper back resting on a flat bench, loaded barbell across her hips, hips lifted so her torso and thighs are horizontal, knees bent at 90 degrees, feet flat on the floor" },
  { id: "patada-gluteo-polea", g: "gluteo", name: "Patada de glúteo en polea", m: "Glúteo mayor", eq: "Polea baja con tobillera",
    steps: ["Coloca la tobillera y sujétate de la máquina.", "Lleva la pierna hacia atrás y arriba.", "Regresa controlado sin tocar el peso."],
    tips: "No arquees la espalda; el movimiento sale de la cadera.", alias: ["patada de gluteo", "kickback", "patada polea"],
    who: "woman", pose: "athletic woman standing at a low cable machine holding the frame, kicking one leg straight back and up with an ankle strap attached to the cable" },
  { id: "abduccion-maquina", g: "gluteo", name: "Abducción de cadera en máquina", m: "Glúteo medio", eq: "Máquina de abductores",
    steps: ["Siéntate con las piernas por dentro de los cojines.", "Abre las piernas empujando hacia afuera.", "Regresa lento."],
    tips: "Inclinarte un poco al frente activa más el glúteo.", alias: ["abductores", "abduccion", "abductor"],
    who: "woman", pose: "athletic woman seated on a hip abduction machine pushing her knees outward against the pads, legs spread open" },
  { id: "sentadilla-bulgara", g: "gluteo", name: "Sentadilla búlgara", m: "Glúteo, cuádriceps", eq: "Mancuernas y banco",
    steps: ["Apoya el empeine de un pie atrás sobre el banco.", "Baja con la pierna de adelante hasta ~90°.", "Sube empujando con el talón."],
    tips: "Inclinar el torso al frente da más trabajo al glúteo.", alias: ["bulgara", "split squat", "búlgara"],
    who: "woman", pose: "athletic woman doing a bulgarian split squat: rear foot resting on a bench behind her, front knee bent at 90 degrees, holding dumbbells at her sides" },
  { id: "peso-muerto-rumano", g: "gluteo", name: "Peso muerto rumano", m: "Glúteos, femorales", eq: "Barra o mancuernas",
    steps: ["De pie con la barra al frente de los muslos.", "Lleva la cadera atrás bajando la barra pegada a las piernas.", "Baja hasta sentir el estiramiento en femorales y sube apretando glúteos."],
    tips: "Rodillas apenas flexionadas y espalda siempre recta.", alias: ["rumano", "rdl", "peso muerto piernas rigidas"],
    who: "woman", pose: "athletic woman in a romanian deadlift: hips pushed far back, flat back, knees slightly bent, holding a loaded barbell at knee height" },
  { id: "puente-gluteo", g: "gluteo", name: "Puente de glúteo", m: "Glúteo mayor", eq: "Peso corporal o mancuerna",
    steps: ["Acuéstate boca arriba con rodillas flexionadas.", "Eleva la cadera apretando glúteos.", "Baja sin tocar el piso."],
    tips: "Empuja con los talones.", alias: ["glute bridge", "puente"],
    who: "woman", pose: "athletic woman LYING ON HER BACK on a gym mat, knees bent, feet flat, hips raised up in a glute bridge, arms on the floor" },

  // ---------- HOMBRO ----------
  { id: "press-militar", g: "hombro", name: "Press militar con barra", m: "Deltoides, tríceps", eq: "Barra",
    steps: ["De pie, barra a la altura de las clavículas.", "Empuja la barra sobre la cabeza hasta extender los brazos.", "Baja controlado a la clavícula."],
    tips: "Aprieta glúteos y abdomen para no arquear la espalda.", alias: ["press militar", "overhead press", "press de hombro"],
    who: "man", pose: "standing upright pressing a loaded barbell straight overhead with arms fully extended, feet shoulder width" },
  { id: "press-arnold", g: "hombro", name: "Press Arnold", m: "Deltoides (las tres porciones)", eq: "Mancuernas y banco",
    steps: ["Sentado, mancuernas al frente con palmas hacia ti.", "Empuja hacia arriba girando las palmas al frente.", "Regresa girando de nuevo."],
    tips: "Movimiento fluido y controlado.", alias: ["arnold"],
    who: "man", pose: "seated on an upright bench pressing two dumbbells overhead with arms extended, palms facing forward" },
  { id: "elevaciones-laterales", g: "hombro", name: "Elevaciones laterales", m: "Deltoide lateral", eq: "Mancuernas",
    steps: ["De pie con una mancuerna en cada mano a los costados.", "Eleva los brazos a los lados hasta la altura de los hombros.", "Baja lento."],
    tips: "Codos ligeramente flexionados; no subas los hombros a las orejas.", alias: ["laterales", "lateral raise", "vuelos laterales"],
    who: "man", pose: "standing and raising two dumbbells out to his sides to shoulder height in a lateral raise, arms forming a T shape" },
  { id: "elevaciones-frontales", g: "hombro", name: "Elevaciones frontales", m: "Deltoide anterior", eq: "Mancuernas o disco",
    steps: ["De pie, sujeta un disco (o una mancuerna en cada mano) frente a los muslos.", "Eleva los brazos rectos al frente hasta la altura de los hombros.", "Baja controlado."],
    tips: "Sin impulso de la espalda.", alias: ["frontales", "front raise"],
    who: "man", pose: "standing holding one weight plate with both hands, raising it straight in front of him to shoulder height" },
  { id: "pajaros", g: "hombro", name: "Pájaros (deltoide posterior)", m: "Deltoide posterior, romboides", eq: "Mancuernas",
    steps: ["Inclina el torso al frente con la espalda recta.", "Abre los brazos a los lados.", "Baja controlado."],
    tips: "Piensa en llevar las manos lejos, no atrás.", alias: ["pajaros", "posterior", "reverse fly"],
    who: "man", pose: "standing bent forward at the hips with a flat back, raising two dumbbells out to his sides in a rear delt fly" },
  { id: "face-pull", g: "hombro", name: "Face pull", m: "Deltoide posterior, manguito rotador", eq: "Polea con cuerda",
    steps: ["Polea a la altura de la cara con cuerda.", "Jala la cuerda hacia la cara separando las manos.", "Regresa controlado."],
    tips: "Codos altos y aprieta las escápulas.", alias: ["facepull", "jalon a la cara"],
    who: "man", pose: "standing at a cable machine pulling a rope attachment towards his face with elbows high and hands apart" },

  // ---------- BÍCEPS ----------
  { id: "curl-barra", g: "biceps", name: "Curl con barra", m: "Bíceps braquial", eq: "Barra recta o Z",
    steps: ["De pie con agarre supino a la anchura de hombros.", "Flexiona los codos subiendo la barra.", "Baja lento sin balancear."],
    tips: "Codos pegados al cuerpo todo el tiempo.", alias: ["curl barra", "barbell curl", "curl de biceps"],
    who: "man", pose: "standing and curling a barbell up to chest height with an underhand grip, elbows tight to his sides" },
  { id: "curl-mancuernas", g: "biceps", name: "Curl alterno con mancuernas", m: "Bíceps", eq: "Mancuernas",
    steps: ["De pie con una mancuerna en cada mano.", "Sube una mancuerna girando la palma hacia arriba.", "Baja y alterna."],
    tips: "Gira la muñeca al subir para contraer más.", alias: ["curl alterno", "curl mancuerna"],
    who: "man", pose: "standing curling one dumbbell up to his shoulder with palm facing up while the other arm hangs down holding a dumbbell" },
  { id: "curl-martillo", g: "biceps", name: "Curl martillo", m: "Braquial, braquiorradial, bíceps", eq: "Mancuernas",
    steps: ["Palmas mirando hacia tu cuerpo.", "Sube las mancuernas sin girar la muñeca.", "Baja controlado."],
    tips: "Ideal para grosor del brazo y antebrazo.", alias: ["martillo", "hammer curl"],
    who: "man", pose: "standing doing a hammer curl, both dumbbells held with a neutral grip, palms facing each other, curled up to shoulder level" },
  { id: "curl-predicador", g: "biceps", name: "Curl predicador", m: "Bíceps (porción corta)", eq: "Banco predicador",
    steps: ["Apoya la parte de atrás de los brazos en el cojín.", "Sube la barra contrayendo el bíceps.", "Baja hasta casi extender."],
    tips: "No extiendas por completo de golpe para cuidar el codo.", alias: ["predicador", "scott", "preacher curl"],
    who: "man", pose: "seated at a preacher curl bench, back of his upper arms resting on the angled pad, curling an EZ bar up" },
  { id: "curl-concentrado", g: "biceps", name: "Curl concentrado", m: "Bíceps", eq: "Mancuerna",
    steps: ["Sentado, apoya el codo en la cara interna del muslo.", "Sube la mancuerna hacia el hombro.", "Baja lento."],
    tips: "Aprieta 1 segundo arriba.", alias: ["concentrado"],
    who: "man", pose: "seated on a bench, elbow resting on the inside of his thigh, curling a single dumbbell up towards his shoulder" },
  { id: "curl-polea", g: "biceps", name: "Curl en polea baja", m: "Bíceps", eq: "Polea con barra",
    steps: ["De frente a la polea baja con la barra.", "Flexiona los codos subiendo la barra.", "Regresa controlado."],
    tips: "La polea mantiene tensión constante.", alias: ["curl polea", "cable curl"],
    who: "man", pose: "standing facing a low cable pulley, curling a short straight bar attached to the cable up to his chest" },

  // ---------- TRÍCEPS ----------
  { id: "jalon-triceps", g: "triceps", name: "Extensión de tríceps en polea", m: "Tríceps", eq: "Polea alta con cuerda o barra",
    steps: ["De pie frente a la polea alta.", "Con los codos pegados, empuja hacia abajo hasta extender.", "Sube controlado hasta 90°."],
    tips: "Solo se mueve el antebrazo.", alias: ["jalon triceps", "pushdown", "triceps polea", "extension polea"],
    who: "man", pose: "standing at a high cable pulley pushing a rope attachment down with his arms fully extended, elbows pinned to his sides" },
  { id: "press-frances", g: "triceps", name: "Press francés", m: "Tríceps (porción larga)", eq: "Barra Z y banco",
    steps: ["Acostado, sostén la barra sobre la frente con brazos extendidos.", "Baja la barra doblando solo los codos.", "Extiende de nuevo."],
    tips: "Codos apuntando al techo, sin abrirlos.", alias: ["frances", "skull crusher", "rompecraneos"],
    who: "man", pose: "LYING FLAT ON HIS BACK on a flat bench holding an EZ curl bar above his forehead with elbows bent pointing to the ceiling" },
  { id: "fondos-banco", g: "triceps", name: "Fondos en banco", m: "Tríceps", eq: "Banco",
    steps: ["Manos en el borde del banco detrás de ti y piernas al frente.", "Baja doblando los codos a 90°.", "Empuja para subir."],
    tips: "Espalda cerca del banco.", alias: ["fondos banco", "bench dips"],
    who: "man", pose: "doing bench dips: hands on the edge of a flat bench behind him, legs extended forward heels on the floor, elbows bent at 90 degrees" },
  { id: "extension-sobre-cabeza", g: "triceps", name: "Extensión sobre la cabeza", m: "Tríceps (porción larga)", eq: "Mancuerna",
    steps: ["Sentado, sostén una mancuerna con ambas manos sobre la cabeza.", "Baja detrás de la cabeza doblando los codos.", "Extiende los brazos."],
    tips: "Codos cerca de la cabeza.", alias: ["extension sobre cabeza", "overhead extension", "nuca"],
    who: "man", pose: "seated holding one heavy dumbbell with both hands behind his head, elbows bent pointing up, upper arms beside his ears" },
  { id: "patada-triceps", g: "triceps", name: "Patada de tríceps", m: "Tríceps", eq: "Mancuerna",
    steps: ["Inclinado con el brazo pegado al cuerpo.", "Extiende el codo llevando la mancuerna atrás.", "Regresa a 90°."],
    tips: "El brazo no se mueve; solo el antebrazo.", alias: ["patada triceps", "kickback triceps"],
    who: "man", pose: "bent over with one knee on a bench, upper arm parallel to the floor, extending the dumbbell straight back in a triceps kickback" },
  { id: "press-cerrado", g: "triceps", name: "Press de banca cerrado", m: "Tríceps, pectoral", eq: "Barra y banco",
    steps: ["Acostado, toma la barra con las manos a la anchura de los hombros.", "Baja a la parte baja del pecho con codos pegados.", "Empuja."],
    tips: "No juntes demasiado las manos para cuidar las muñecas.", alias: ["press cerrado", "close grip"],
    who: "man", pose: "LYING FLAT ON HIS BACK on a flat bench pressing a barbell with a narrow shoulder-width grip, elbows close to his body" },

  // ---------- ABDOMEN ----------
  { id: "crunch", g: "abdomen", name: "Crunch abdominal", m: "Recto abdominal", eq: "Colchoneta",
    steps: ["Boca arriba con rodillas flexionadas.", "Despega los hombros del piso contrayendo el abdomen.", "Baja lento."],
    tips: "No jales el cuello con las manos.", alias: ["crunch", "abdominales", "encogimientos"],
    who: "woman", pose: "athletic woman LYING ON HER BACK on a gym mat with knees bent, curling her shoulders up off the mat in an abdominal crunch, hands lightly behind her head" },
  { id: "plancha", g: "abdomen", name: "Plancha", m: "Core completo", eq: "Peso corporal",
    steps: ["Apoya antebrazos y puntas de los pies.", "Mantén el cuerpo en línea recta.", "Sostén el tiempo indicado respirando."],
    tips: "Aprieta glúteos y no dejes caer la cadera.", alias: ["plank", "plancha frontal"],
    who: "woman", pose: "athletic woman holding a forearm plank on a gym mat, body perfectly straight from head to heels" },
  { id: "elevacion-piernas", g: "abdomen", name: "Elevación de piernas colgado", m: "Abdomen inferior, flexores de cadera", eq: "Barra fija",
    steps: ["Cuélgate de la barra.", "Eleva las piernas rectas hasta 90°.", "Baja sin balancearte."],
    tips: "Controla la bajada.", alias: ["elevacion de piernas", "leg raise", "colgado"],
    who: "man", pose: "hanging from a pull-up bar with straight arms, legs raised straight forward to 90 degrees forming an L shape" },
  { id: "rueda-abdominal", g: "abdomen", name: "Rueda abdominal", m: "Core completo", eq: "Rueda abdominal",
    steps: ["De rodillas, sujeta la rueda.", "Rueda al frente estirando el cuerpo.", "Regresa contrayendo el abdomen."],
    tips: "No dejes que se hunda la espalda baja.", alias: ["rueda", "ab wheel", "rodillo"],
    who: "man", pose: "kneeling on a mat rolling an ab wheel forward, body extended almost parallel to the floor, arms straight" },
  { id: "russian-twist", g: "abdomen", name: "Giros rusos", m: "Oblicuos", eq: "Disco o balón",
    steps: ["Sentado con el torso inclinado y pies elevados.", "Gira el torso de lado a lado con el peso.", "Mantén el abdomen firme."],
    tips: "Gira el torso, no solo los brazos.", alias: ["russian twist", "giros rusos", "giros"],
    who: "woman", pose: "athletic woman seated on a mat leaning back with feet raised off the floor, twisting her torso to one side holding a weight plate" },
  { id: "crunch-polea", g: "abdomen", name: "Crunch en polea", m: "Recto abdominal", eq: "Polea alta con cuerda",
    steps: ["De rodillas frente a la polea, cuerda junto a la cabeza.", "Flexiona el torso llevando los codos a los muslos.", "Regresa controlado."],
    tips: "Usa el abdomen, no la cadera.", alias: ["crunch polea", "cable crunch"],
    who: "man", pose: "kneeling in front of a high cable pulley, holding a rope beside his head, torso crunched down with elbows towards his thighs" },
];

export const exerciseById = (id) => EXERCISES.find((e) => e.id === id);
export const imgOf = (e) => `/assets/ejercicios/${e.id}.webp`;
export const videoOf = (g) => `/assets/ejercicios/grupo-${g}.mp4`;

const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** Busca el ejercicio que aparece en un renglón de rutina ("Sentadilla 4x8 — 60kg" → sentadilla) */
export function matchExercise(line) {
  const t = norm(line);
  let best = null, len = 0;
  for (const e of EXERCISES) {
    for (const k of [e.name, ...(e.alias || [])]) {
      const n = norm(k);
      if (n.length > len && t.includes(n)) { best = e; len = n.length; }
    }
  }
  return best;
}

// ---------- UI compartida (panel del socio y editor del coach) ----------

export const groupOf = (g) => GROUPS.find((x) => x.id === g);
export const byGroup = (g) => EXERCISES.filter((e) => e.g === g);

/** Video en loop del grupo; si aún no existe el archivo se queda la imagen de portada */
export function groupVideoHTML(g) {
  const cover = byGroup(g)[0];
  return `<div class="ex-hero"><img src="${imgOf(cover)}" alt="" loading="lazy">
    <video src="${videoOf(g)}" muted loop playsinline autoplay preload="metadata" aria-hidden="true"></video>
    <div class="ex-hero-cap"><small>${byGroup(g).length} ejercicios</small><b>${esc(groupOf(g).name)}</b></div></div>`;
}
/** Quita los videos que no cargan (archivo inexistente o sin conexión) */
export function bindVideos(root) {
  root.querySelectorAll(".ex-hero video").forEach((v) => {
    v.addEventListener("error", () => v.remove(), { once: true });
    v.addEventListener("playing", () => v.classList.add("on"), { once: true });
    v.play?.().catch(() => {});
  });
}

export const exerciseCardHTML = (e, i = 0) => `<button type="button" class="ex-card reveal" data-ex="${e.id}" style="--i:${i}">
  <img src="${imgOf(e)}" alt="${esc(e.name)}" loading="lazy"><span><b>${esc(e.name)}</b><small>${esc(e.m)}</small></span></button>`;

export function exerciseModal(e) {
  return modal(`<div class="ex-detail">
    <img class="ex-detail-img" src="${imgOf(e)}" alt="${esc(e.name)}">
    <span class="chip-mini">${esc(groupOf(e.g).name)}</span>
    <h3 class="h3 mt-s">${esc(e.name)}</h3>
    <div class="ex-facts"><div><small>Músculos</small><b>${esc(e.m)}</b></div><div><small>Equipo</small><b>${esc(e.eq)}</b></div></div>
    <h4 class="mt-s">Cómo hacerlo</h4>
    <ol class="ex-steps">${e.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
    ${e.tips ? `<div class="ex-tip">${icon("flame")}<p>${esc(e.tips)}</p></div>` : ""}</div>`, { wide: true });
}

/** Activa los botones [data-ex] dentro de root para abrir el detalle */
export function bindExerciseButtons(root) {
  root.querySelectorAll("[data-ex]").forEach((b) => (b.onclick = (ev) => { ev.preventDefault(); const e = exerciseById(b.dataset.ex); if (e) exerciseModal(e); }));
}

/** Selector para el coach: devuelve el ejercicio elegido */
export function pickExercise() {
  return new Promise((res) => {
    let g = GROUPS[0].id;
    const m = modal(`<h3 class="h3">Agregar ejercicio</h3>
      <div class="seg scroll" data-g>${GROUPS.map((x) => `<button type="button" data-gid="${x.id}">${esc(x.name)}</button>`).join("")}</div>
      <div class="ex-grid" data-l></div>`, { wide: true, onClose: () => res(null) });
    const draw = () => {
      m.el.querySelectorAll("[data-gid]").forEach((b) => b.classList.toggle("on", b.dataset.gid === g));
      $("[data-l]", m.el).innerHTML = byGroup(g).map(exerciseCardHTML).join("");
      m.el.querySelectorAll("[data-ex]").forEach((b) => (b.onclick = () => { res(exerciseById(b.dataset.ex)); m.close(); }));
    };
    m.el.querySelectorAll("[data-gid]").forEach((b) => (b.onclick = () => { g = b.dataset.gid; draw(); }));
    draw();
  });
}
