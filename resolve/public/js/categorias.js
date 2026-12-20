// Lista única de categorias: usada pelo servidor (validação) e pelo aplicativo (telas).
// Ajuste aqui para refletir as categorias da versão anterior do Resolve.
export const CATEGORIAS = [
  { id: 'eletricista', nome: 'Eletricista', icone: '⚡' },
  { id: 'encanador', nome: 'Encanador', icone: '🚰' },
  { id: 'limpeza', nome: 'Limpeza e diarista', icone: '🧽' },
  { id: 'pintura', nome: 'Pintura', icone: '🎨' },
  { id: 'montagem', nome: 'Montagem de móveis', icone: '🪛' },
  { id: 'chaveiro', nome: 'Chaveiro', icone: '🔑' },
  { id: 'ar_condicionado', nome: 'Ar-condicionado', icone: '❄️' },
  { id: 'reparos', nome: 'Reparos gerais', icone: '🔨' },
  { id: 'jardinagem', nome: 'Jardinagem', icone: '🌿' },
  { id: 'informatica', nome: 'Informática', icone: '💻' },
];

export const RAIOS_KM = [2, 5, 10, 20];

export function nomeCategoria(id) {
  const c = CATEGORIAS.find((x) => x.id === id);
  return c ? c.nome : id;
}

export function iconeCategoria(id) {
  const c = CATEGORIAS.find((x) => x.id === id);
  return c ? c.icone : '🛠️';
}
