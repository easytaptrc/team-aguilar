// Base de alimentos: catálogo integrado (valores aproximados por 100 g), alimentos del coach,
// alimentos propios del socio, búsqueda, lectura de texto libre y códigos de barras (Open Food Facts).
import { db, collection, getDocs } from "./firebase.js";
import { $, esc, icon, modal, toast } from "./ui.js";

/* Formato compacto: [nombre, kcal, proteína, carbohidratos, grasa, categoría, "porción:g|porción:g", "sinónimos"]
   Valores por 100 g (o 100 ml en bebidas). Son promedios de tablas de composición (USDA / SMAE) y etiquetas comunes. */
const RAW = [
  // ---- Proteínas animales
  ["Pechuga de pollo cocida", 165, 31, 0, 3.6, "Proteína", "filete:120|pieza mediana:170", "pollo pechuga asada a la plancha"],
  ["Pechuga de pollo (peso en crudo)", 120, 22.5, 0, 2.6, "Proteína", "filete:150", "pollo crudo cruda"],
  ["Muslo de pollo cocido sin piel", 209, 26, 0, 10.9, "Proteína", "pieza:90", "pierna muslo pollo"],
  ["Pollo rostizado con piel", 239, 27, 0, 14, "Proteína", "pieza:150|1/4 de pollo:250", "rostizado"],
  ["Huevo entero", 143, 12.6, 0.7, 9.5, "Proteína", "pieza:50", "huevo huevos estrellado cocido"],
  ["Clara de huevo", 52, 10.9, 0.7, 0.2, "Proteína", "pieza:33|taza:240", "claras"],
  ["Huevo revuelto con aceite", 170, 11, 1.5, 13, "Proteína", "2 huevos:110", "revueltos"],
  ["Atún en agua drenado", 116, 25.5, 0, 0.8, "Proteína", "lata:100", "atun lata"],
  ["Atún en aceite drenado", 198, 29, 0, 8.2, "Proteína", "lata:100", "atun aceite"],
  ["Salmón cocido", 206, 22, 0, 12.4, "Proteína", "filete:150", "salmon"],
  ["Tilapia cocida", 128, 26, 0, 2.7, "Proteína", "filete:120", "pescado blanco mojarra"],
  ["Camarón cocido", 99, 24, 0.2, 0.3, "Proteína", "taza:145|pieza:10", "camarones"],
  ["Sardina en salsa de tomate", 186, 17, 2, 12, "Proteína", "pieza:40|lata:215", "sardinas"],
  ["Carne molida de res 90/10 cocida", 217, 26, 0, 11.8, "Proteína", "taza:150", "molida res magra picadillo"],
  ["Bistec de res magro cocido", 200, 29, 0, 8.5, "Proteína", "bistec:120", "res filete asado"],
  ["Arrachera cocida", 240, 27, 0, 14, "Proteína", "porción:150", "arrachera fajita res"],
  ["Carne asada", 250, 27, 0, 15, "Proteína", "porción:150", "asada"],
  ["Lomo de cerdo cocido", 175, 28, 0, 6.6, "Proteína", "porción:120", "cerdo puerco lomo"],
  ["Pechuga de pavo cocida", 135, 30, 0, 1, "Proteína", "porción:100", "pavo"],
  ["Jamón de pavo", 104, 16, 2, 3.5, "Proteína", "rebanada:20", "jamon"],
  ["Salchicha de pavo", 180, 12, 4, 13, "Proteína", "pieza:40", "salchichas"],
  ["Chorizo", 455, 24, 2, 38, "Proteína", "porción:50", ""],
  ["Tocino", 541, 37, 1.4, 42, "Proteína", "tira:8", "bacon"],
  ["Carne seca / machaca", 410, 33, 11, 26, "Proteína", "porción:30", "machaca carne seca"],
  ["Chicharrón de cerdo", 544, 61, 0, 31, "Proteína", "puñado:15", "chicharron"],
  ["Proteína en polvo (whey)", 400, 80, 8, 6, "Proteína", "scoop:30", "proteina whey suplemento batido"],
  // ---- Lácteos
  ["Leche entera", 61, 3.2, 4.8, 3.3, "Lácteo", "taza:240|vaso:250", "leche"],
  ["Leche descremada", 34, 3.4, 5, 0.1, "Lácteo", "taza:240|vaso:250", "leche light"],
  ["Leche deslactosada light", 42, 3.3, 5, 1, "Lácteo", "taza:240|vaso:250", "deslactosada"],
  ["Leche de almendra sin azúcar", 15, 0.6, 0.3, 1.2, "Lácteo", "taza:240", "almendra bebida vegetal"],
  ["Yogur griego natural sin azúcar", 59, 10, 3.6, 0.4, "Lácteo", "envase:150|taza:200", "yogurt griego"],
  ["Yogur natural", 61, 3.5, 4.7, 3.3, "Lácteo", "taza:245|envase:150", "yogurt"],
  ["Yogur bebible de sabor", 80, 3, 13, 1.7, "Lácteo", "botella:250", "yogurt bebible"],
  ["Queso panela", 230, 19, 3, 16, "Lácteo", "rebanada:30", "panela"],
  ["Queso Oaxaca", 356, 22, 2.5, 28, "Lácteo", "porción:30", "quesillo oaxaca"],
  ["Queso fresco", 299, 18, 3, 24, "Lácteo", "porción:30", ""],
  ["Queso cottage", 98, 11, 3.4, 4.3, "Lácteo", "taza:225|cucharada:15", "cottage"],
  ["Queso manchego", 376, 26, 1, 30, "Lácteo", "rebanada:20", "manchego"],
  ["Queso amarillo (rebanada)", 307, 16, 8, 24, "Lácteo", "rebanada:20", "americano amarillo"],
  ["Requesón", 170, 11, 4, 12, "Lácteo", "cucharada:20", "requeson"],
  ["Crema", 290, 2.4, 3, 30, "Lácteo", "cucharada:15", "crema acida"],
  ["Mantequilla", 717, 0.9, 0.1, 81, "Grasa", "cucharadita:5|cucharada:14", "mantequilla"],
  // ---- Cereales y tubérculos
  ["Tortilla de maíz", 218, 5.7, 44.6, 2.9, "Cereal", "pieza:30", "tortilla maiz"],
  ["Tortilla de harina", 304, 8.4, 50, 7.8, "Cereal", "pieza:45", "tortilla harina"],
  ["Tortilla de harina integral", 290, 9, 46, 7, "Cereal", "pieza:40", "integral"],
  ["Arroz blanco cocido", 130, 2.7, 28.2, 0.3, "Cereal", "taza:160|1/2 taza:80", "arroz"],
  ["Arroz rojo a la mexicana", 160, 3, 28, 4, "Cereal", "taza:150|1/2 taza:75", "arroz rojo"],
  ["Arroz integral cocido", 123, 2.7, 25.6, 1, "Cereal", "taza:195", "integral"],
  ["Avena en hojuelas (cruda)", 389, 16.9, 66.3, 6.9, "Cereal", "1/2 taza:40|taza:80|cucharada:10", "avena"],
  ["Avena preparada con leche", 85, 4.5, 12, 2, "Cereal", "taza:240", "avena cocida"],
  ["Pan de caja blanco", 265, 9, 49, 3.2, "Cereal", "rebanada:25", "pan blanco bimbo"],
  ["Pan de caja integral", 247, 13, 41, 3.4, "Cereal", "rebanada:28", "pan integral"],
  ["Bolillo", 270, 9, 55, 2, "Cereal", "pieza:70", "telera pan"],
  ["Pan árabe / pita", 275, 9, 55.7, 1.2, "Cereal", "pieza:60", "pita"],
  ["Bagel", 257, 10, 50, 1.6, "Cereal", "pieza:100", ""],
  ["Pasta cocida", 158, 5.8, 30.9, 0.9, "Cereal", "taza:140", "spaghetti espagueti fideo macarron"],
  ["Papa cocida", 87, 1.9, 20.1, 0.1, "Cereal", "pieza mediana:150", "papa papas"],
  ["Papas a la francesa", 312, 3.4, 41, 15, "Cereal", "orden mediana:115", "papas fritas"],
  ["Camote cocido", 90, 2, 20.7, 0.2, "Cereal", "pieza:130", "camote batata"],
  ["Elote cocido", 96, 3.4, 21, 1.5, "Cereal", "pieza:100|taza de granos:150", "elote esquite maiz"],
  ["Quinoa cocida", 120, 4.4, 21.3, 1.9, "Cereal", "taza:185", "quinoa quinua"],
  ["Cereal de caja azucarado", 380, 6, 85, 3, "Cereal", "taza:30", "cereal"],
  ["Granola", 471, 10, 64, 20, "Cereal", "1/4 taza:30|cucharada:10", "granola"],
  ["Galletas Marías", 430, 7, 75, 11, "Cereal", "pieza:6", "maria galleta"],
  ["Tostada horneada", 417, 8, 75, 9, "Cereal", "pieza:12", "tostada"],
  ["Totopos", 489, 6.6, 63, 23, "Cereal", "puñado:28", "totopos nachos"],
  ["Palomitas naturales", 387, 13, 78, 4.5, "Cereal", "taza:8", "palomitas"],
  ["Hot cake", 227, 6, 30.7, 8, "Cereal", "pieza:75", "hotcake panqueque"],
  // ---- Leguminosas
  ["Frijoles de olla", 132, 8.9, 23.7, 0.5, "Leguminosa", "taza:170|1/2 taza:85", "frijol frijoles negros bayos"],
  ["Frijoles refritos", 140, 6, 18, 5, "Leguminosa", "1/2 taza:120|cucharada:30", "refritos"],
  ["Lentejas cocidas", 116, 9, 20, 0.4, "Leguminosa", "taza:200", "lenteja"],
  ["Garbanzos cocidos", 164, 8.9, 27.4, 2.6, "Leguminosa", "taza:165", "garbanzo"],
  ["Habas cocidas", 110, 7.6, 19.7, 0.4, "Leguminosa", "taza:170", "haba"],
  // ---- Frutas
  ["Manzana", 52, 0.3, 13.8, 0.2, "Fruta", "pieza:180", "manzana"],
  ["Plátano", 89, 1.1, 22.8, 0.3, "Fruta", "pieza:120", "platano banana"],
  ["Naranja", 47, 0.9, 11.8, 0.1, "Fruta", "pieza:140", ""],
  ["Mandarina", 53, 0.8, 13.3, 0.3, "Fruta", "pieza:90", ""],
  ["Papaya", 43, 0.5, 10.8, 0.3, "Fruta", "taza:145", ""],
  ["Sandía", 30, 0.6, 7.6, 0.2, "Fruta", "taza:150|rebanada:280", "sandia"],
  ["Melón", 34, 0.8, 8.2, 0.2, "Fruta", "taza:160", "melon"],
  ["Fresas", 32, 0.7, 7.7, 0.3, "Fruta", "taza:150|pieza:12", "fresa"],
  ["Mango", 60, 0.8, 15, 0.4, "Fruta", "pieza:200|taza:165", ""],
  ["Piña", 50, 0.5, 13.1, 0.1, "Fruta", "taza:165|rebanada:85", "pina"],
  ["Uvas", 69, 0.7, 18.1, 0.2, "Fruta", "taza:150", "uva"],
  ["Pera", 57, 0.4, 15.2, 0.1, "Fruta", "pieza:180", ""],
  ["Guayaba", 68, 2.6, 14.3, 1, "Fruta", "pieza:55", ""],
  ["Kiwi", 61, 1.1, 14.7, 0.5, "Fruta", "pieza:75", ""],
  ["Arándanos", 57, 0.7, 14.5, 0.3, "Fruta", "taza:148", "arandanos blueberries moras"],
  ["Durazno", 39, 0.9, 9.5, 0.3, "Fruta", "pieza:150", "durazno melocoton"],
  ["Jícama", 38, 0.7, 8.8, 0.1, "Fruta", "taza:130", "jicama"],
  ["Pasas", 299, 3.1, 79, 0.5, "Fruta", "cucharada:10", "uvas pasa"],
  ["Dátil", 282, 2.5, 75, 0.4, "Fruta", "pieza:8", "datil"],
  // ---- Verduras
  ["Brócoli cocido", 35, 2.4, 7.2, 0.4, "Verdura", "taza:156", "brocoli"],
  ["Espinaca cruda", 23, 2.9, 3.6, 0.4, "Verdura", "taza:30", "espinacas"],
  ["Lechuga", 15, 1.4, 2.9, 0.2, "Verdura", "taza:50", ""],
  ["Jitomate", 18, 0.9, 3.9, 0.2, "Verdura", "pieza:120", "tomate rojo"],
  ["Pepino", 15, 0.7, 3.6, 0.1, "Verdura", "pieza:200|taza:120", ""],
  ["Zanahoria", 41, 0.9, 9.6, 0.2, "Verdura", "pieza:70|taza:128", ""],
  ["Calabacita cocida", 15, 1.1, 2.7, 0.4, "Verdura", "pieza:200|taza:180", "calabacitas zucchini"],
  ["Nopales cocidos", 15, 1.3, 3.3, 0.1, "Verdura", "taza:150|pieza:50", "nopal"],
  ["Chayote cocido", 22, 0.6, 4.5, 0.5, "Verdura", "taza:160", ""],
  ["Champiñones", 22, 3.1, 3.3, 0.3, "Verdura", "taza:70", "hongos champinon"],
  ["Cebolla", 40, 1.1, 9.3, 0.1, "Verdura", "pieza:110", ""],
  ["Pimiento morrón", 26, 1, 6, 0.3, "Verdura", "pieza:120", "morron pimiento"],
  ["Ejotes cocidos", 35, 1.9, 7.9, 0.3, "Verdura", "taza:125", "ejote"],
  ["Coliflor cocida", 23, 1.8, 4.1, 0.5, "Verdura", "taza:125", ""],
  ["Ensalada verde", 17, 1.3, 3.3, 0.2, "Verdura", "taza:60|plato:150", "ensalada"],
  ["Verduras mixtas cocidas", 65, 2.9, 13, 0.2, "Verdura", "taza:180", "verduras al vapor"],
  ["Chile jalapeño", 29, 0.9, 6.5, 0.4, "Verdura", "pieza:15", "chile jalapeno"],
  ["Salsa casera (verde o roja)", 30, 1, 6, 0.5, "Verdura", "cucharada:15", "salsa"],
  ["Pico de gallo", 20, 0.8, 4.5, 0.2, "Verdura", "cucharada:15|taza:150", ""],
  // ---- Grasas y semillas
  ["Aguacate", 160, 2, 8.5, 14.7, "Grasa", "pieza:150|1/3 pieza:50|rebanada:30", "aguacate palta"],
  ["Guacamole", 157, 2, 9, 14, "Grasa", "cucharada:15", ""],
  ["Aceite de oliva", 884, 0, 0, 100, "Grasa", "cucharadita:5|cucharada:14", "aceite oliva"],
  ["Aceite vegetal", 884, 0, 0, 100, "Grasa", "cucharadita:5|cucharada:14", "aceite"],
  ["Almendras", 579, 21, 21.6, 49.9, "Grasa", "pieza:1.2|puñado:28", "almendra"],
  ["Nueces", 654, 15, 13.7, 65, "Grasa", "puñado:28|mitad:2", "nuez"],
  ["Cacahuates", 567, 25.8, 16.1, 49.2, "Grasa", "puñado:28", "cacahuate mani"],
  ["Crema de cacahuate", 588, 25, 20, 50, "Grasa", "cucharada:16", "mantequilla de mani peanut"],
  ["Semillas de chía", 486, 16.5, 42, 30.7, "Grasa", "cucharada:12", "chia"],
  ["Pistaches", 560, 20, 27.5, 45, "Grasa", "puñado:28", "pistache"],
  ["Mayonesa", 680, 1, 0.6, 75, "Grasa", "cucharada:14", "mayonesa"],
  ["Mayonesa light", 324, 0.9, 9, 33, "Grasa", "cucharada:15", ""],
  // ---- Bebidas
  ["Refresco de cola", 42, 0, 10.6, 0, "Bebida", "lata:355|botella 600 ml:600", "coca cola refresco soda"],
  ["Refresco sin azúcar", 0.4, 0, 0, 0, "Bebida", "lata:355|botella 600 ml:600", "coca zero light"],
  ["Jugo de naranja", 45, 0.7, 10.4, 0.2, "Bebida", "vaso:250", "jugo"],
  ["Agua de horchata", 54, 0.5, 11.5, 0.7, "Bebida", "vaso:250", "horchata"],
  ["Agua de jamaica con azúcar", 40, 0, 10, 0, "Bebida", "vaso:250", "jamaica agua fresca"],
  ["Café americano", 2, 0.1, 0, 0, "Bebida", "taza:240", "cafe"],
  ["Capuchino / latte", 37, 2, 3, 2, "Bebida", "taza:350", "latte capuchino cafe con leche"],
  ["Cerveza", 43, 0.5, 3.6, 0, "Bebida", "lata:355|caguama:940", "cerveza caguama chela"],
  ["Cerveza light", 29, 0.2, 1.3, 0, "Bebida", "lata:355", "light ultra"],
  ["Vino tinto", 85, 0.1, 2.6, 0, "Bebida", "copa:150", "vino"],
  ["Tequila / destilado", 231, 0, 0, 0, "Bebida", "caballito:45", "tequila mezcal whisky ron vodka"],
  ["Bebida deportiva", 26, 0, 6.4, 0, "Bebida", "botella:600", "gatorade powerade"],
  ["Bebida energética", 45, 0, 11, 0, "Bebida", "lata:355", "energetica monster red bull"],
  ["Licuado de plátano con leche", 71, 3, 10.5, 2.3, "Bebida", "vaso:360", "licuado"],
  ["Smoothie verde", 50, 1, 11, 0.5, "Bebida", "vaso:350", "jugo verde"],
  // ---- Platillos y comida rápida (por 100 g; la porción trae el peso típico)
  ["Taco de pastor", 200, 11.3, 16, 10, "Platillo", "pieza:80", "tacos al pastor"],
  ["Taco de bistec", 200, 13, 15.3, 9.4, "Platillo", "pieza:85", "tacos asada"],
  ["Taco de suadero", 250, 11.3, 16, 15, "Platillo", "pieza:80", "tacos suadero"],
  ["Taco de carnitas", 247, 13, 15.3, 14, "Platillo", "pieza:85", "tacos carnitas"],
  ["Taco de barbacoa", 212, 13, 15.3, 10.6, "Platillo", "pieza:85", "tacos barbacoa"],
  ["Taco de guisado", 190, 7, 20, 9, "Platillo", "pieza:100", "tacos de guisado canasta"],
  ["Taco dorado / flauta", 250, 11.7, 20, 13.3, "Platillo", "pieza:60", "flautas tacos dorados"],
  ["Quesadilla de maíz con queso", 256, 12.2, 24.4, 12.2, "Platillo", "pieza:90", "quesadilla"],
  ["Quesadilla de harina con queso", 300, 13, 25, 16, "Platillo", "pieza:100", "sincronizada"],
  ["Gordita de chicharrón", 267, 8, 26.7, 14.7, "Platillo", "pieza:150", "gordita"],
  ["Sope", 208, 6.7, 25, 9.2, "Platillo", "pieza:120", "sopes"],
  ["Tamal", 200, 6.7, 21.3, 10, "Platillo", "pieza:150", "tamales"],
  ["Tamal de dulce", 231, 3, 34.6, 9.2, "Platillo", "pieza:130", ""],
  ["Enchiladas con pollo", 183, 10.7, 15, 8.7, "Platillo", "orden (3 pzas):300|pieza:100", "enchiladas verdes rojas"],
  ["Chilaquiles con pollo", 171, 8, 15.7, 8.6, "Platillo", "orden:350", "chilaquiles"],
  ["Molletes", 255, 10, 29, 11, "Platillo", "pieza:110", "mollete"],
  ["Pozole", 80, 5.6, 8, 2.8, "Platillo", "plato:500", "pozole"],
  ["Caldo de pollo", 67, 6.7, 3.3, 2.9, "Platillo", "plato:450", "consome caldo"],
  ["Sopa de fideo", 60, 1.6, 8.8, 2, "Platillo", "plato:250", "sopa"],
  ["Tinga de pollo", 150, 15, 5, 7.5, "Platillo", "taza:200", "tinga"],
  ["Picadillo de res", 170, 13, 6, 10, "Platillo", "taza:200", "picadillo"],
  ["Bistec a la mexicana", 170, 18, 4, 9, "Platillo", "orden:200", ""],
  ["Fajitas de pollo", 150, 20, 5, 6, "Platillo", "orden:200", "fajitas"],
  ["Milanesa de pollo empanizada", 260, 20, 12, 15, "Platillo", "pieza:150", "milanesa"],
  ["Pescado empanizado", 232, 15, 17, 11, "Platillo", "filete:130", "empanizado"],
  ["Albóndigas en caldillo", 180, 12, 6, 12, "Platillo", "pieza:40", "albondigas"],
  ["Huevos a la mexicana", 110, 6.5, 2.5, 8, "Platillo", "orden (2 huevos):200", ""],
  ["Ceviche de pescado", 90, 12, 6, 2, "Platillo", "taza:200|tostada:120", "ceviche"],
  ["Coctel de camarón", 80, 9, 9, 1, "Platillo", "vaso:350", "coctel"],
  ["Torta de jamón", 220, 8.8, 24, 9.6, "Platillo", "pieza:250", "torta"],
  ["Torta de milanesa", 250, 10.9, 23.4, 12.5, "Platillo", "pieza:320", ""],
  ["Burrito de carne con frijoles", 220, 10, 24, 8.8, "Platillo", "pieza:250", "burrito"],
  ["Hamburguesa sencilla", 245, 12.7, 18.2, 13.6, "Platillo", "pieza:220", "hamburguesa"],
  ["Pizza de pepperoni", 273, 11.8, 30.9, 11.4, "Platillo", "rebanada:110", "pizza"],
  ["Hot dog", 264, 9.1, 21.8, 15.5, "Platillo", "pieza:110", "hotdog jocho"],
  ["Sushi (rollo California)", 142, 4.4, 21, 4, "Platillo", "pieza:28|rollo (8 pzas):225", "sushi"],
  ["Ensalada César con pollo", 150, 10, 5, 10, "Platillo", "plato:300", "cesar"],
  ["Espagueti a la boloñesa", 150, 7, 18, 5, "Platillo", "plato:350", "spaghetti bolonesa"],
  ["Wrap de pollo", 210, 14, 20, 8, "Platillo", "pieza:200", "wrap"],
  ["Sándwich de pavo", 210, 13, 25, 6, "Platillo", "pieza:180", "sandwich"],
  // ---- Dulces y snacks
  ["Azúcar", 387, 0, 100, 0, "Dulce / snack", "cucharadita:4", "azucar"],
  ["Miel", 304, 0.3, 82, 0, "Dulce / snack", "cucharada:21|cucharadita:7", "miel maple"],
  ["Mermelada", 250, 0.4, 65, 0.1, "Dulce / snack", "cucharada:20", ""],
  ["Chocolate de leche", 535, 7.6, 59, 30, "Dulce / snack", "cuadrito:10|barra:40", "chocolate"],
  ["Chocolate amargo 70 %", 598, 7.8, 46, 43, "Dulce / snack", "cuadrito:10", "chocolate oscuro"],
  ["Galletas con chispas de chocolate", 490, 5, 66, 23, "Dulce / snack", "pieza:13", "galletas chokis"],
  ["Papas fritas de bolsa", 536, 7, 53, 34, "Dulce / snack", "bolsa:45", "papitas sabritas"],
  ["Helado", 207, 3.5, 23.6, 11, "Dulce / snack", "bola:70", "nieve helado"],
  ["Pan dulce (concha)", 380, 7, 55, 15, "Dulce / snack", "pieza:70", "concha pan dulce"],
  ["Dona glaseada", 420, 5, 50, 23, "Dulce / snack", "pieza:60", "dona"],
  ["Pastel", 390, 4.5, 52, 18, "Dulce / snack", "rebanada:100", "pastel"],
  ["Barra de proteína", 350, 30, 35, 10, "Dulce / snack", "barra:60", "barra proteina"],
  ["Barra de granola", 450, 7, 66, 17, "Dulce / snack", "barra:25", ""],
];

export const norm = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9/ ]+/g, " ").replace(/\s+/g, " ").trim();
const lite = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, "-");
const r1 = (v) => Math.round((Number(v) || 0) * 10) / 10;

export const BUILTIN = RAW.map(([name, kcal, p, c, f, cat, por, alias]) => ({
  id: `b:${slug(name)}`, name, kcal, p, c, f, cat, src: "base",
  portions: (por || "").split("|").filter(Boolean).map((x) => { const [n, g] = x.split(":"); return { n, g: Number(g) }; }),
  alias: alias || "",
}));
export const CATEGORIES = [...new Set(BUILTIN.map((f) => f.cat))];

/** Valores para una cantidad en gramos */
export function nutrientsFor(food, grams) {
  const k = (Number(grams) || 0) / 100;
  return { kcal: Math.round(food.kcal * k), p: r1(food.p * k), c: r1(food.c * k), f: r1(food.f * k) };
}

/* ---------- Catálogos del coach y del socio (con caché) ---------- */
let coachCache = null;
export async function loadCoachFoods(force = false) {
  if (coachCache && !force) return coachCache;
  try {
    const s = await getDocs(collection(db, "foods"));
    coachCache = s.docs.map((d) => ({ ...d.data(), id: `c:${d.id}`, docId: d.id, src: "coach" })).filter((f) => f.name);
  } catch (e) { console.warn("foods", e); coachCache = []; }
  return coachCache;
}
export function clearCoachFoods() { coachCache = null; }

const myCache = new Map();
export async function loadMyFoods(memberId, force = false) {
  if (myCache.has(memberId) && !force) return myCache.get(memberId);
  let list = [];
  try {
    const s = await getDocs(collection(db, "members", memberId, "myfoods"));
    list = s.docs.map((d) => ({ ...d.data(), id: `m:${d.id}`, docId: d.id, src: "mine" })).filter((f) => f.name);
  } catch (e) { console.warn("myfoods", e); }
  myCache.set(memberId, list);
  return list;
}
export function clearMyFoods(memberId) { myCache.delete(memberId); }

/* ---------- Búsqueda ---------- */
export function searchFoods(q, pool, max = 30) {
  const nq = norm(q);
  if (!nq) return [];
  const words = nq.split(" ").filter((w) => w.length > 1 || /\d/.test(w));
  // Singular: "huevos" → "huevo", "tortillas" → "tortilla"
  const sq = nq.split(" ").map((w) => (w.length > 4 ? w.replace(/(es|s)$/, "") : w)).join(" ");
  const scored = [];
  for (const [idx, f] of pool.entries()) {
    const name = norm(f.name), hay = `${name} ${norm(f.alias)} ${norm(f.brand)}`;
    let s = 0;
    if (name === nq || name === sq) s += 100;
    else if (name.startsWith(nq) || name.startsWith(sq)) s += 60;
    else if (hay.includes(nq)) s += 40;
    let hits = 0;
    for (const w of words) {
      const stem = w.length > 4 ? w.replace(/(es|s)$/, "") : w;
      if (hay.split(" ").some((t) => t.startsWith(stem))) { hits++; s += 12; }
    }
    if (words.length && !hits && s < 40) continue;
    if (words.length > 1 && hits < Math.ceil(words.length / 2) && s < 40) continue;
    s += f.src === "mine" ? 8 : f.src === "coach" ? 6 : 0;
    s -= name.length / 200 + idx / 1000; // los más comunes (primeros del catálogo) y nombres cortos primero
    scored.push([s, f]);
  }
  return scored.sort((a, b) => b[0] - a[0]).slice(0, max).map((x) => x[1]);
}

/* ---------- Texto libre: "2 tacos de pastor, 1 coca y 150 g de arroz" ---------- */
const NUMS = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, medio: 0.5, media: 0.5, cuarto: 0.25, doble: 2 };
const UNIT_RX = /^(g|gr|grs|gramos?|kg|kilos?|ml|mililitros?|l|lts?|litros?|tazas?|cucharadas?|cdas?|cucharaditas?|cditas?|piezas?|pzas?|pz|rebanadas?|latas?|vasos?|scoops?|medidas?|punados?|platos?|ordenes|orden|porcion(?:es)?|filetes?|bolsas?|botellas?|copas?|caballitos?|barras?|bolas?|tiras?)\b\.?/;
const UNIT_KEY = (u) => {
  u = norm(u);
  if (/^(g|gr|grs|gramo)/.test(u)) return "g";
  if (/^(kg|kilo)/.test(u)) return "kg";
  if (/^(ml|mililitro)/.test(u)) return "ml";
  if (/^(l|lt|lts|litro)$/.test(u) || /^litro/.test(u)) return "l";
  if (/^(cucharadita|cdita)/.test(u)) return "cucharadita";
  if (/^(cucharada|cda)/.test(u)) return "cucharada";
  if (/^(pieza|pza|pz)/.test(u)) return "pieza";
  if (/^(scoop|medida)/.test(u)) return "scoop";
  if (/^orden/.test(u)) return "orden";
  if (/^porcion/.test(u)) return "porción";
  return u.replace(/(es|s)$/, "");
};

function parseQty(s) {
  let m = s.match(/^(\d+)\s+(\d)\/(\d)\b\s*/);              // 1 1/2
  if (m) return [Number(m[1]) + Number(m[2]) / Number(m[3]), s.slice(m[0].length)];
  m = s.match(/^(\d)\/(\d)\b\s*/);                          // 1/2
  if (m) return [Number(m[1]) / Number(m[2]), s.slice(m[0].length)];
  m = s.match(/^(\d+(?:[.,]\d+)?)\s*/);                     // 2 · 150 · 1.5
  if (m) return [Number(m[1].replace(",", ".")), s.slice(m[0].length)];
  m = s.match(/^([a-zñ]+)\s+/);                             // dos · medio
  if (m && NUMS[m[1]] != null) {
    let q = NUMS[m[1]], rest = s.slice(m[0].length);
    const y = rest.match(/^y\s+(medio|media)\s+/);          // una y media
    if (y) { q += 0.5; rest = rest.slice(y[0].length); }
    return [q, rest];
  }
  return [null, s];
}

/** Convierte cantidad + unidad en gramos para un alimento. Devuelve { grams, unitLabel } */
export function gramsFor(food, qty, unit) {
  const q = qty == null ? 1 : qty;
  if (unit === "g" || unit === "ml") return { grams: q, unitLabel: unit };
  if (unit === "kg" || unit === "l") return { grams: q * 1000, unitLabel: unit === "kg" ? "kg" : "L" };
  const ps = food.portions || [];
  if (unit) {
    const p = ps.find((x) => norm(x.n) === unit) || ps.find((x) => norm(x.n).startsWith(unit)) || ps.find((x) => norm(x.n).includes(unit));
    if (p) return { grams: q * p.g, unitLabel: p.n };
    const generic = { cucharada: 15, cucharadita: 5, taza: 240, vaso: 250, scoop: 30, punado: 28, lata: 355, plato: 300 }[unit];
    if (generic) return { grams: q * generic, unitLabel: unit };
  }
  if (ps[0]) return { grams: q * ps[0].g, unitLabel: ps[0].n };
  return { grams: qty == null ? 100 : q * 100, unitLabel: qty == null ? "g" : "× 100 g" };
}

export function parseMealText(text, pool) {
  // "una y media" / "2 y medio" se convierten en número antes de separar por "y"
  const pre = lite(text)
    .replace(/\b(un|una|uno)\s+y\s+medi[oa]\b/g, "1.5").replace(/\bdos\s+y\s+medi[oa]\b/g, "2.5").replace(/\btres\s+y\s+medi[oa]\b/g, "3.5")
    .replace(/\b(\d+)\s+y\s+medi[oa]\b/g, (_, n) => String(Number(n) + 0.5));
  const chunks = pre
    .split(/\n|,|;|\+|\s+y\s+(?=(?:\d|un|una|uno|dos|tres|cuatro|cinco|seis|medio|media|\d))|\s+con\s+(?=(?:\d|un|una|dos|tres|medio|media))/)
    .map((s) => s.trim()).filter(Boolean);
  return chunks.map((raw) => {
    let s = lite(raw).replace(/[¿?¡!"]/g, "").replace(/^(me comi|comi|desayune|cene|tome|bebi)\s+/, "");
    let [qty, rest] = parseQty(s);
    // "1/0", "0 tortillas", cantidades absurdas → se ignoran (se toma 1 porción)
    if (qty != null && (!Number.isFinite(qty) || qty <= 0 || qty > 5000)) qty = null;
    let unit = null;
    // Cantidad al final: "pechuga de pollo 200g"
    const tail = qty == null && rest.match(/\s(\d+(?:[.,]\d+)?)\s*(g|gr|grs|gramos|ml|kg|piezas?|pzas?)\.?$/);
    if (tail) { qty = Number(tail[1].replace(",", ".")); unit = UNIT_KEY(tail[2]); rest = rest.slice(0, tail.index).trim(); }
    const um = !unit && rest.match(UNIT_RX);
    if (um) { unit = UNIT_KEY(um[1]); rest = rest.slice(um[0].length).trim(); }
    rest = rest.replace(/^(de|del)\s+/, "").trim();
    const matches = searchFoods(rest || raw, pool, 6);
    const food = matches[0] || null;
    // Sin unidad escrita pero con el nombre de una porción ("caguama", "orden"): se usa esa porción
    if (food && !unit) { const p = (food.portions || []).find((x) => norm(x.n).length > 3 && ` ${rest} `.includes(` ${norm(x.n).split(" ")[0]} `)); if (p) unit = norm(p.n); }
    const g = food ? gramsFor(food, qty, unit) : null;
    return { raw, qty: qty ?? 1, unit, food, matches, grams: g?.grams || 0, unitLabel: g?.unitLabel || "" };
  });
}

/* ---------- Código de barras: Open Food Facts (base abierta, gratuita) ---------- */
export async function lookupBarcode(code) {
  code = String(code || "").replace(/\D/g, "");
  if (code.length < 6) throw new Error("Código inválido");
  const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,product_name_es,brands,nutriments,serving_quantity,serving_size,quantity`);
  if (!r.ok) throw new Error("No se encontró el producto");
  const j = await r.json();
  const p = j.product;
  if (!p || j.status === 0) throw new Error("Producto no encontrado en la base pública");
  const n = p.nutriments || {};
  const kcal = n["energy-kcal_100g"] ?? (n["energy_100g"] ? n["energy_100g"] / 4.184 : null);
  if (kcal == null) throw new Error("El producto no tiene información nutricional");
  const sq = Number(p.serving_quantity) || 0;
  return {
    id: `x:${code}`, src: "barcode", barcode: code,
    name: (p.product_name_es || p.product_name || `Producto ${code}`).trim(), brand: (p.brands || "").split(",")[0].trim(),
    kcal: Math.round(kcal), p: r1(n.proteins_100g), c: r1(n.carbohydrates_100g), f: r1(n.fat_100g),
    cat: "Empaquetado", portions: sq > 0 ? [{ n: `porción (${p.serving_size || sq + " g"})`.slice(0, 40), g: sq }] : [],
  };
}

let zxingP = null;
const loadZxing = () => (zxingP ||= new Promise((res, rej) => {
  const s = document.createElement("script");
  s.src = "https://cdn.jsdelivr.net/npm/@zxing/library@0.20.0/umd/index.min.js";
  s.onload = () => res(window.ZXing); s.onerror = () => { zxingP = null; rej(new Error("No se pudo cargar el lector")); };
  document.head.appendChild(s);
}));

/** Abre la cámara y devuelve el código leído (o lo que escriba el usuario). null si cancela. */
export function scanBarcode() {
  return new Promise((resolve) => {
    let done = false, stream = null, raf = 0, reader = null;
    const finish = (v) => {
      if (done) return; done = true; cancelAnimationFrame(raf); try { reader?.reset(); } catch {}
      stream?.getTracks().forEach((t) => t.stop());
      document.querySelectorAll(".scan-box video").forEach((x) => x.srcObject?.getTracks?.().forEach((t) => t.stop()));
      m.close(); resolve(v);
    };
    const m = modal(`<h3 class="h3">${icon("barcode")} Escanear código de barras</h3>
      <div class="scan-box"><video data-v playsinline muted></video><i class="scan-line"></i></div>
      <p class="muted small center" data-st>Apunta la cámara al código del empaque…</p>
      <form class="row gap-s mt-s" data-f><input class="inp mono grow" name="c" inputmode="numeric" placeholder="O escribe el número del código"><button class="btn btn-metal">Buscar</button></form>`,
      { onClose: () => finish(null) });
    $("[data-f]", m.el).onsubmit = (e) => { e.preventDefault(); const v = e.target.c.value.replace(/\D/g, ""); if (v.length >= 6) finish(v); else toast("Escribe el código completo", "err"); };
    const v = $("[data-v]", m.el), st = $("[data-st]", m.el);
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("sin cámara");
        if ("BarcodeDetector" in window) {
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
          // Si cerró el escáner mientras se abría la cámara, se apaga de inmediato
          if (done) { stream.getTracks().forEach((t) => t.stop()); return; }
          v.srcObject = stream; await v.play();
          const det = new window.BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128"] });
          const tick = async () => {
            if (done) return;
            const codes = await det.detect(v).catch(() => []);
            if (codes[0]?.rawValue) return finish(codes[0].rawValue);
            raf = requestAnimationFrame(tick);
          };
          tick();
        } else {
          const ZX = await loadZxing();
          if (done) return;
          reader = new ZX.BrowserMultiFormatReader();
          await reader.decodeFromConstraints({ video: { facingMode: "environment" } }, v, (res) => { if (res) finish(res.getText()); });
          if (done) { try { reader.reset(); } catch {} v.srcObject?.getTracks?.().forEach((t) => t.stop()); }
        }
      } catch (e) { console.warn(e); st.textContent = "No se pudo abrir la cámara. Escribe el número que aparece bajo las barras."; v.closest(".scan-box").hidden = true; }
    })();
  });
}
