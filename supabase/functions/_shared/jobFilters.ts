/**
 * Cópia adaptada de shared/jobFilters.ts para as Edge Functions (Deno):
 * imports com extensão .ts, sem APIs de Node. Filtros de vagas e a regra de casamento dos alertas.
 * Ao mudar uma regra aqui, mudar também no arquivo original (e
 * vice-versa) para as duas versões não divergirem.
 */
/**
 * Utilitários compartilhados de filtro de vagas (cliente e servidor).
 *
 * - Normalização de texto/localidade (sem acento, sem maiúsculas).
 * - Correspondência de localidade (cidade, UF ou estado).
 * - Distância aproximada por coordenadas de cidades brasileiras.
 * - Extração de salário e inferência de PCD / contrato / turno.
 *
 * As coordenadas são aproximadas (centro da cidade) e servem apenas para
 * ordenar/filtrar por proximidade — nunca são apresentadas como exatas.
 */

export function normalizeText(value: string): string {
  return (value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const STATE_UF: Record<string, string> = {
  acre: 'AC',
  alagoas: 'AL',
  amapa: 'AP',
  amazonas: 'AM',
  bahia: 'BA',
  ceara: 'CE',
  'distrito federal': 'DF',
  'espirito santo': 'ES',
  goias: 'GO',
  maranhao: 'MA',
  'mato grosso': 'MT',
  'mato grosso do sul': 'MS',
  'minas gerais': 'MG',
  para: 'PA',
  paraiba: 'PB',
  parana: 'PR',
  pernambuco: 'PE',
  piaui: 'PI',
  'rio de janeiro': 'RJ',
  'rio grande do norte': 'RN',
  'rio grande do sul': 'RS',
  rondonia: 'RO',
  roraima: 'RR',
  'santa catarina': 'SC',
  'sao paulo': 'SP',
  sergipe: 'SE',
  tocantins: 'TO',
};

export const UF_SET = new Set(Object.values(STATE_UF));

export interface CityCoord {
  lat: number;
  lon: number;
  uf: string;
  name: string;
}

/** Coordenadas aproximadas (centro da cidade) das principais cidades brasileiras. Chave normalizada. */
export const CITY_COORDS: Record<string, CityCoord> = {
  'sao paulo': { lat: -23.55, lon: -46.63, uf: 'SP', name: 'São Paulo' },
  'mogi das cruzes': { lat: -23.52, lon: -46.19, uf: 'SP', name: 'Mogi das Cruzes' },
  suzano: { lat: -23.54, lon: -46.31, uf: 'SP', name: 'Suzano' },
  guarulhos: { lat: -23.45, lon: -46.53, uf: 'SP', name: 'Guarulhos' },
  'sao bernardo do campo': { lat: -23.69, lon: -46.55, uf: 'SP', name: 'São Bernardo do Campo' },
  'santo andre': { lat: -23.66, lon: -46.53, uf: 'SP', name: 'Santo André' },
  osasco: { lat: -23.53, lon: -46.79, uf: 'SP', name: 'Osasco' },
  campinas: { lat: -22.91, lon: -47.06, uf: 'SP', name: 'Campinas' },
  santos: { lat: -23.96, lon: -46.33, uf: 'SP', name: 'Santos' },
  'sao jose dos campos': { lat: -23.22, lon: -45.89, uf: 'SP', name: 'São José dos Campos' },
  sorocaba: { lat: -23.5, lon: -47.46, uf: 'SP', name: 'Sorocaba' },
  jundiai: { lat: -23.19, lon: -46.88, uf: 'SP', name: 'Jundiaí' },
  piracicaba: { lat: -22.73, lon: -47.65, uf: 'SP', name: 'Piracicaba' },
  'ribeirao preto': { lat: -21.18, lon: -47.81, uf: 'SP', name: 'Ribeirão Preto' },
  bauru: { lat: -22.31, lon: -49.06, uf: 'SP', name: 'Bauru' },
  'sao jose do rio preto': { lat: -20.81, lon: -49.38, uf: 'SP', name: 'São José do Rio Preto' },
  franca: { lat: -20.54, lon: -47.4, uf: 'SP', name: 'Franca' },
  taubate: { lat: -23.03, lon: -45.56, uf: 'SP', name: 'Taubaté' },
  limeira: { lat: -22.56, lon: -47.4, uf: 'SP', name: 'Limeira' },
  americana: { lat: -22.74, lon: -47.33, uf: 'SP', name: 'Americana' },
  indaiatuba: { lat: -23.09, lon: -47.22, uf: 'SP', name: 'Indaiatuba' },
  hortolandia: { lat: -22.86, lon: -47.22, uf: 'SP', name: 'Hortolândia' },
  'mogi guacu': { lat: -22.37, lon: -46.94, uf: 'SP', name: 'Mogi Guaçu' },
  itaquaquecetuba: { lat: -23.49, lon: -46.35, uf: 'SP', name: 'Itaquaquecetuba' },
  'ferraz de vasconcelos': { lat: -23.54, lon: -46.37, uf: 'SP', name: 'Ferraz de Vasconcelos' },
  poa: { lat: -23.53, lon: -46.35, uf: 'SP', name: 'Poá' },
  aruja: { lat: -23.4, lon: -46.32, uf: 'SP', name: 'Arujá' },
  'santa isabel': { lat: -23.32, lon: -46.22, uf: 'SP', name: 'Santa Isabel' },
  guararema: { lat: -23.42, lon: -46.03, uf: 'SP', name: 'Guararema' },
  'biritiba mirim': { lat: -23.58, lon: -46.04, uf: 'SP', name: 'Biritiba Mirim' },
  salesopolis: { lat: -23.53, lon: -45.84, uf: 'SP', name: 'Salesópolis' },
  itapevi: { lat: -23.55, lon: -46.93, uf: 'SP', name: 'Itapevi' },
  barueri: { lat: -23.51, lon: -46.88, uf: 'SP', name: 'Barueri' },
  carapicuiba: { lat: -23.52, lon: -46.84, uf: 'SP', name: 'Carapicuíba' },
  cotia: { lat: -23.6, lon: -46.92, uf: 'SP', name: 'Cotia' },
  'embu das artes': { lat: -23.64, lon: -46.85, uf: 'SP', name: 'Embu das Artes' },
  'taboao da serra': { lat: -23.6, lon: -46.77, uf: 'SP', name: 'Taboão da Serra' },
  diadema: { lat: -23.69, lon: -46.62, uf: 'SP', name: 'Diadema' },
  maua: { lat: -23.67, lon: -46.46, uf: 'SP', name: 'Mauá' },
  'sao caetano do sul': { lat: -23.62, lon: -46.55, uf: 'SP', name: 'São Caetano do Sul' },
  'sao vicente': { lat: -23.96, lon: -46.39, uf: 'SP', name: 'São Vicente' },
  'praia grande': { lat: -24.01, lon: -46.4, uf: 'SP', name: 'Praia Grande' },
  guaruja: { lat: -24.0, lon: -46.26, uf: 'SP', name: 'Guarujá' },
  cubatao: { lat: -23.89, lon: -46.42, uf: 'SP', name: 'Cubatão' },
  'sao carlos': { lat: -22.02, lon: -47.89, uf: 'SP', name: 'São Carlos' },
  araraquara: { lat: -21.79, lon: -48.18, uf: 'SP', name: 'Araraquara' },
  'presidente prudente': { lat: -22.12, lon: -51.39, uf: 'SP', name: 'Presidente Prudente' },
  aracatuba: { lat: -21.21, lon: -50.44, uf: 'SP', name: 'Araçatuba' },
  marilia: { lat: -22.21, lon: -49.95, uf: 'SP', name: 'Marília' },
  botucatu: { lat: -22.89, lon: -48.45, uf: 'SP', name: 'Botucatu' },
  'rio de janeiro': { lat: -22.91, lon: -43.17, uf: 'RJ', name: 'Rio de Janeiro' },
  niteroi: { lat: -22.88, lon: -43.1, uf: 'RJ', name: 'Niterói' },
  'duque de caxias': { lat: -22.79, lon: -43.31, uf: 'RJ', name: 'Duque de Caxias' },
  'nova iguacu': { lat: -22.76, lon: -43.45, uf: 'RJ', name: 'Nova Iguaçu' },
  petropolis: { lat: -22.51, lon: -43.18, uf: 'RJ', name: 'Petrópolis' },
  'volta redonda': { lat: -22.52, lon: -44.1, uf: 'RJ', name: 'Volta Redonda' },
  'belo horizonte': { lat: -19.92, lon: -43.94, uf: 'MG', name: 'Belo Horizonte' },
  uberlandia: { lat: -18.92, lon: -48.28, uf: 'MG', name: 'Uberlândia' },
  uberaba: { lat: -19.75, lon: -47.93, uf: 'MG', name: 'Uberaba' },
  'montes claros': { lat: -16.73, lon: -43.86, uf: 'MG', name: 'Montes Claros' },
  'juiz de fora': { lat: -21.76, lon: -43.35, uf: 'MG', name: 'Juiz de Fora' },
  curitiba: { lat: -25.43, lon: -49.27, uf: 'PR', name: 'Curitiba' },
  londrina: { lat: -23.31, lon: -51.17, uf: 'PR', name: 'Londrina' },
  maringa: { lat: -23.43, lon: -51.93, uf: 'PR', name: 'Maringá' },
  cascavel: { lat: -24.96, lon: -53.46, uf: 'PR', name: 'Cascavel' },
  'ponta grossa': { lat: -25.09, lon: -50.16, uf: 'PR', name: 'Ponta Grossa' },
  'porto alegre': { lat: -30.03, lon: -51.23, uf: 'RS', name: 'Porto Alegre' },
  'caxias do sul': { lat: -29.17, lon: -51.18, uf: 'RS', name: 'Caxias do Sul' },
  pelotas: { lat: -31.77, lon: -52.34, uf: 'RS', name: 'Pelotas' },
  'santa maria': { lat: -29.69, lon: -53.81, uf: 'RS', name: 'Santa Maria' },
  salvador: { lat: -12.97, lon: -38.5, uf: 'BA', name: 'Salvador' },
  recife: { lat: -8.05, lon: -34.9, uf: 'PE', name: 'Recife' },
  fortaleza: { lat: -3.73, lon: -38.52, uf: 'CE', name: 'Fortaleza' },
  goiania: { lat: -16.69, lon: -49.25, uf: 'GO', name: 'Goiânia' },
  anapolis: { lat: -16.33, lon: -48.95, uf: 'GO', name: 'Anápolis' },
  brasilia: { lat: -15.79, lon: -47.88, uf: 'DF', name: 'Brasília' },
  florianopolis: { lat: -27.6, lon: -48.55, uf: 'SC', name: 'Florianópolis' },
  blumenau: { lat: -26.92, lon: -49.07, uf: 'SC', name: 'Blumenau' },
  joinville: { lat: -26.3, lon: -48.85, uf: 'SC', name: 'Joinville' },
  vitoria: { lat: -20.32, lon: -40.34, uf: 'ES', name: 'Vitória' },
  manaus: { lat: -3.12, lon: -60.02, uf: 'AM', name: 'Manaus' },
  belem: { lat: -1.46, lon: -48.5, uf: 'PA', name: 'Belém' },
  'joao pessoa': { lat: -7.12, lon: -34.86, uf: 'PB', name: 'João Pessoa' },
  natal: { lat: -5.79, lon: -35.21, uf: 'RN', name: 'Natal' },
  maceio: { lat: -9.67, lon: -35.74, uf: 'AL', name: 'Maceió' },
  aracaju: { lat: -10.95, lon: -37.07, uf: 'SE', name: 'Aracaju' },
  teresina: { lat: -5.09, lon: -42.8, uf: 'PI', name: 'Teresina' },
  cuiaba: { lat: -15.6, lon: -56.1, uf: 'MT', name: 'Cuiabá' },
  'campo grande': { lat: -20.47, lon: -54.62, uf: 'MS', name: 'Campo Grande' },
  palmas: { lat: -10.18, lon: -48.33, uf: 'TO', name: 'Palmas' },
  macapa: { lat: 0.03, lon: -51.07, uf: 'AP', name: 'Macapá' },
  'porto velho': { lat: -8.76, lon: -63.9, uf: 'RO', name: 'Porto Velho' },
  'rio branco': { lat: -9.97, lon: -67.81, uf: 'AC', name: 'Rio Branco' },
  'boa vista': { lat: 2.82, lon: -60.67, uf: 'RR', name: 'Boa Vista' },
  'sao luis': { lat: -2.53, lon: -44.3, uf: 'MA', name: 'São Luís' },
  'lauro de freitas': { lat: -12.89, lon: -38.33, uf: 'BA', name: 'Lauro de Freitas' },
  camacari: { lat: -12.7, lon: -38.32, uf: 'BA', name: 'Camaçari' },
  'feira de santana': { lat: -12.27, lon: -38.97, uf: 'BA', name: 'Feira de Santana' },
  'vitoria da conquista': { lat: -14.87, lon: -40.84, uf: 'BA', name: 'Vitória da Conquista' },
  itabuna: { lat: -14.79, lon: -39.28, uf: 'BA', name: 'Itabuna' },
  ilheus: { lat: -14.79, lon: -39.04, uf: 'BA', name: 'Ilhéus' },
  jequie: { lat: -13.85, lon: -40.08, uf: 'BA', name: 'Jequié' },
  'teixeira de freitas': { lat: -17.54, lon: -39.74, uf: 'BA', name: 'Teixeira de Freitas' },
  barreiras: { lat: -12.15, lon: -44.99, uf: 'BA', name: 'Barreiras' },
  'porto seguro': { lat: -16.45, lon: -39.07, uf: 'BA', name: 'Porto Seguro' },
  'jaboatao dos guararapes': { lat: -8.11, lon: -35.01, uf: 'PE', name: 'Jaboatão dos Guararapes' },
  olinda: { lat: -7.99, lon: -34.85, uf: 'PE', name: 'Olinda' },
  paulista: { lat: -7.94, lon: -34.87, uf: 'PE', name: 'Paulista' },
  caruaru: { lat: -8.28, lon: -35.98, uf: 'PE', name: 'Caruaru' },
  petrolina: { lat: -9.39, lon: -40.51, uf: 'PE', name: 'Petrolina' },
  caucaia: { lat: -3.74, lon: -38.66, uf: 'CE', name: 'Caucaia' },
  'juazeiro do norte': { lat: -7.21, lon: -39.31, uf: 'CE', name: 'Juazeiro do Norte' },
  sobral: { lat: -3.69, lon: -40.35, uf: 'CE', name: 'Sobral' },
  maracanau: { lat: -3.88, lon: -38.62, uf: 'CE', name: 'Maracanaú' },
  'aparecida de goiania': { lat: -16.82, lon: -49.25, uf: 'GO', name: 'Aparecida de Goiânia' },
  'rio verde': { lat: -17.79, lon: -50.93, uf: 'GO', name: 'Rio Verde' },
  luziania: { lat: -16.25, lon: -47.95, uf: 'GO', name: 'Luziânia' },
  'senador canedo': { lat: -16.71, lon: -49.09, uf: 'GO', name: 'Senador Canedo' },
  contagem: { lat: -19.93, lon: -44.05, uf: 'MG', name: 'Contagem' },
  betim: { lat: -19.97, lon: -44.2, uf: 'MG', name: 'Betim' },
  ipatinga: { lat: -19.47, lon: -42.53, uf: 'MG', name: 'Ipatinga' },
  'sete lagoas': { lat: -19.47, lon: -44.25, uf: 'MG', name: 'Sete Lagoas' },
  divinopolis: { lat: -20.14, lon: -44.89, uf: 'MG', name: 'Divinópolis' },
  'governador valadares': { lat: -18.85, lon: -41.96, uf: 'MG', name: 'Governador Valadares' },
  'campos dos goytacazes': { lat: -21.76, lon: -41.33, uf: 'RJ', name: 'Campos dos Goytacazes' },
  'belford roxo': { lat: -22.76, lon: -43.4, uf: 'RJ', name: 'Belford Roxo' },
  'sao joao de meriti': { lat: -22.8, lon: -43.37, uf: 'RJ', name: 'São João de Meriti' },
  'nova friburgo': { lat: -22.28, lon: -42.53, uf: 'RJ', name: 'Nova Friburgo' },
  teresopolis: { lat: -22.42, lon: -42.98, uf: 'RJ', name: 'Teresópolis' },
  'cabo frio': { lat: -22.88, lon: -42.03, uf: 'RJ', name: 'Cabo Frio' },
  'braganca paulista': { lat: -22.95, lon: -46.54, uf: 'SP', name: 'Bragança Paulista' },
  atibaia: { lat: -23.12, lon: -46.55, uf: 'SP', name: 'Atibaia' },
  itu: { lat: -23.26, lon: -47.3, uf: 'SP', name: 'Itu' },
  valinhos: { lat: -22.97, lon: -46.99, uf: 'SP', name: 'Valinhos' },
  jacarei: { lat: -23.31, lon: -45.97, uf: 'SP', name: 'Jacareí' },
  pindamonhangaba: { lat: -22.92, lon: -45.46, uf: 'SP', name: 'Pindamonhangaba' },
  ourinhos: { lat: -22.98, lon: -49.87, uf: 'SP', name: 'Ourinhos' },
  catanduva: { lat: -21.14, lon: -48.98, uf: 'SP', name: 'Catanduva' },
  birigui: { lat: -21.29, lon: -50.34, uf: 'SP', name: 'Birigui' },
  lins: { lat: -21.68, lon: -49.74, uf: 'SP', name: 'Lins' },
  assis: { lat: -22.66, lon: -50.41, uf: 'SP', name: 'Assis' },
  itapetininga: { lat: -23.59, lon: -48.05, uf: 'SP', name: 'Itapetininga' },
  votuporanga: { lat: -20.42, lon: -49.97, uf: 'SP', name: 'Votuporanga' },
  'mogi mirim': { lat: -22.43, lon: -46.95, uf: 'SP', name: 'Mogi Mirim' },
  registro: { lat: -24.49, lon: -47.84, uf: 'SP', name: 'Registro' },
  'sao jose': { lat: -27.61, lon: -48.63, uf: 'SC', name: 'São José' },
  palhoca: { lat: -27.65, lon: -48.67, uf: 'SC', name: 'Palhoça' },
  itajai: { lat: -26.9, lon: -48.66, uf: 'SC', name: 'Itajaí' },
  criciuma: { lat: -28.68, lon: -49.37, uf: 'SC', name: 'Criciúma' },
  chapeco: { lat: -27.1, lon: -52.62, uf: 'SC', name: 'Chapecó' },
  lages: { lat: -27.82, lon: -50.33, uf: 'SC', name: 'Lages' },
  tubarao: { lat: -28.47, lon: -49.01, uf: 'SC', name: 'Tubarão' },
  canoas: { lat: -29.91, lon: -51.18, uf: 'RS', name: 'Canoas' },
  'sao leopoldo': { lat: -29.76, lon: -51.15, uf: 'RS', name: 'São Leopoldo' },
  'novo hamburgo': { lat: -29.68, lon: -51.13, uf: 'RS', name: 'Novo Hamburgo' },
  gravatai: { lat: -29.94, lon: -50.99, uf: 'RS', name: 'Gravataí' },
  viamao: { lat: -30.08, lon: -51.02, uf: 'RS', name: 'Viamão' },
  'passo fundo': { lat: -28.26, lon: -52.41, uf: 'RS', name: 'Passo Fundo' },
  'sao jose dos pinhais': { lat: -25.53, lon: -49.21, uf: 'PR', name: 'São José dos Pinhais' },
  colombo: { lat: -25.29, lon: -49.22, uf: 'PR', name: 'Colombo' },
  'foz do iguacu': { lat: -25.55, lon: -54.59, uf: 'PR', name: 'Foz do Iguaçu' },
  guarapuava: { lat: -25.39, lon: -51.46, uf: 'PR', name: 'Guarapuava' },
  paranagua: { lat: -25.52, lon: -48.52, uf: 'PR', name: 'Paranaguá' },
  toledo: { lat: -24.71, lon: -53.74, uf: 'PR', name: 'Toledo' },
  'vila velha': { lat: -20.33, lon: -40.29, uf: 'ES', name: 'Vila Velha' },
  serra: { lat: -20.13, lon: -40.31, uf: 'ES', name: 'Serra' },
  cariacica: { lat: -20.26, lon: -40.42, uf: 'ES', name: 'Cariacica' },
  linhares: { lat: -19.39, lon: -40.07, uf: 'ES', name: 'Linhares' },
  colatina: { lat: -19.53, lon: -40.63, uf: 'ES', name: 'Colatina' },
  'cachoeiro de itapemirim': { lat: -20.85, lon: -41.12, uf: 'ES', name: 'Cachoeiro de Itapemirim' },
  guarapari: { lat: -20.67, lon: -40.5, uf: 'ES', name: 'Guarapari' },
  ananindeua: { lat: -1.37, lon: -48.37, uf: 'PA', name: 'Ananindeua' },
  santarem: { lat: -2.44, lon: -54.7, uf: 'PA', name: 'Santarém' },
  maraba: { lat: -5.37, lon: -49.12, uf: 'PA', name: 'Marabá' },
  imperatriz: { lat: -5.53, lon: -47.47, uf: 'MA', name: 'Imperatriz' },
  parnaiba: { lat: -2.91, lon: -41.78, uf: 'PI', name: 'Parnaíba' },
  mossoro: { lat: -5.19, lon: -37.34, uf: 'RN', name: 'Mossoró' },
  parnamirim: { lat: -5.92, lon: -35.26, uf: 'RN', name: 'Parnamirim' },
  'campina grande': { lat: -7.23, lon: -35.88, uf: 'PB', name: 'Campina Grande' },
  arapiraca: { lat: -9.75, lon: -36.66, uf: 'AL', name: 'Arapiraca' },
  rondonopolis: { lat: -16.47, lon: -54.64, uf: 'MT', name: 'Rondonópolis' },
  'varzea grande': { lat: -15.65, lon: -56.13, uf: 'MT', name: 'Várzea Grande' },
  sinop: { lat: -11.86, lon: -55.51, uf: 'MT', name: 'Sinop' },
  dourados: { lat: -22.22, lon: -54.81, uf: 'MS', name: 'Dourados' },
  'tres lagoas': { lat: -20.78, lon: -51.7, uf: 'MS', name: 'Três Lagoas' },
  corumba: { lat: -19.01, lon: -57.65, uf: 'MS', name: 'Corumbá' },
  ceilandia: { lat: -15.82, lon: -48.11, uf: 'DF', name: 'Ceilândia' },
  taguatinga: { lat: -15.83, lon: -48.06, uf: 'DF', name: 'Taguatinga' },
  samambaia: { lat: -15.88, lon: -48.09, uf: 'DF', name: 'Samambaia' },
  araguaina: { lat: -7.19, lon: -48.21, uf: 'TO', name: 'Araguaína' },
  gurupi: { lat: -11.73, lon: -49.07, uf: 'TO', name: 'Gurupi' },
};

const GENERIC_LOCATIONS = new Set([
  'brasil',
  'brazil',
  'remote',
  'remoto',
  'remoto brasil',
  'remoto brazil',
  'remote brazil',
  'remote brasil',
  'brasil remoto',
  'brazil remote',
  'todo o brasil',
  'todo brasil',
  'anywhere',
  'worldwide',
]);

export function isGenericLocation(location: string): boolean {
  return GENERIC_LOCATIONS.has(normalizeText(location));
}

export interface ParsedLocation {
  city: string;
  uf: string;
  raw: string;
}

/** Separa "Cidade, UF" / "Cidade - SP" / "Cidade/SP" em cidade e UF. */
export function parseLocation(location: string): ParsedLocation {
  const raw = (location || '').trim();
  const parts = raw.split(/[,/-]/).map((p) => p.trim()).filter(Boolean);
  const cityNorm = normalizeText(parts[0] || '');
  let uf = '';
  for (const part of parts.slice(1)) {
    const n = normalizeText(part);
    if (n.length === 2 && UF_SET.has(n.toUpperCase())) {
      uf = n.toUpperCase();
      break;
    }
    if (STATE_UF[n]) {
      uf = STATE_UF[n];
      break;
    }
  }
  return { city: cityNorm, uf, raw };
}

export function findCityCoord(location: string): CityCoord | undefined {
  const { city } = parseLocation(location);
  if (CITY_COORDS[city]) return CITY_COORDS[city];
  // Cidade sem UF ou com nome parcial: tenta prefixo (ex.: "mogi" -> "mogi das cruzes" não é único, então só casa exata).
  return undefined;
}

/**
 * Cidade conhecida mais próxima de uma coordenada (geolocalização do
 * navegador). A coordenada em si nunca sai do navegador: só a cidade
 * aproximada é usada, como base do filtro de proximidade.
 */
export function findNearestCity(
  lat: number,
  lon: number,
): { city: CityCoord; distanceKm: number } | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const here: CityCoord = { lat, lon, uf: '', name: '' };
  let best: { city: CityCoord; distanceKm: number } | null = null;
  for (const city of Object.values(CITY_COORDS)) {
    const km = Math.round(haversineKm(here, city));
    if (!best || km < best.distanceKm) best = { city, distanceKm: km };
  }
  return best;
}

/** Distância em linha reta (Haversine) entre duas coordenadas, em km. */
export function haversineKm(a: CityCoord, b: CityCoord): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/**
 * Distância aproximada (km) da vaga até a cidade de referência.
 * Retorna null quando a distância não pode ser calculada (cidade da vaga ou
 * de referência sem coordenada conhecida, ou local genérico).
 */
export function jobDistanceKm(
  jobLocation: string,
  referenceLocation: string,
): number | null {
  const ref = findCityCoord(referenceLocation);
  if (!ref) return null;
  const job = findCityCoord(jobLocation);
  if (!job) return null;
  if (job.uf && ref.uf && job.uf !== ref.uf) {
    // Mesma cidade em outro estado não deve casar: coordenadas diferentes já resolvem.
  }
  const km = haversineKm(ref, job);
  return Math.round(km);
}

/**
 * A localidade da vaga corresponde à localidade digitada?
 * Aceita cidade (inteira ou parcial, ex.: "Mogi" casa com "Mogi das Cruzes"),
 * UF ("SP") ou nome do estado ("São Paulo"). "Brasil" e locais genéricos
 * (Remoto, Brasil) sempre casam — vagas remotas valem para qualquer lugar.
 */
export function locationMatches(jobLocation: string, query: string): boolean {
  const q = normalizeText(query);
  if (!q || q === 'brasil' || q === 'brazil') return true;
  if (!jobLocation) return false;
  if (isGenericLocation(jobLocation)) return true;

  const job = parseLocation(jobLocation);
  const queryParsed = parseLocation(query);
  const queryCity = queryParsed.city;
  const queryUf =
    queryParsed.uf ||
    (q.length === 2 && UF_SET.has(q.toUpperCase()) ? q.toUpperCase() : '') ||
    STATE_UF[q] ||
    '';

  if (queryUf && job.uf) return job.uf === queryUf;
  if (queryUf && !job.uf) {
    // Vaga sem UF: só casa se o estado aparecer por extenso no texto.
    return normalizeText(jobLocation).includes(q);
  }

  // Cidade: casa se um nome contém o outro ("mogi" <-> "mogi das cruzes").
  // Cidade vazia (local desconhecido) nunca casa por acidente.
  if (queryCity) {
    if (job.city && (job.city.includes(queryCity) || queryCity.includes(job.city))) return true;
    if (normalizeText(jobLocation).includes(queryCity)) return true;
  }

  return false;
}

/** A localidade digitada é uma cidade/UF específica (não "Brasil")? */
export function isSpecificLocation(query: string): boolean {
  const q = normalizeText(query);
  return Boolean(q) && q !== 'brasil' && q !== 'brazil';
}

/**
 * Localidade da vaga x localidade digitada, levando em conta a modalidade:
 * - Vaga remota (ou sem modalidade definida e sem cidade): vale para qualquer lugar.
 * - Vaga presencial/híbrida: só vale se a cidade/UF for a digitada. Uma vaga
 *   presencial sem cidade informada não entra no resultado de uma cidade
 *   específica — não dá para afirmar que ela é daquela cidade.
 */
export function locationMatchesForJob(
  jobLocation: string,
  workMode: string,
  query: string,
): boolean {
  if (!isSpecificLocation(query)) return true;
  if (isGenericLocation(jobLocation)) {
    return workMode === 'Remoto' || workMode === '';
  }
  return locationMatches(jobLocation, query);
}

/** Texto a exibir para a localidade; nunca inventa cidade. */
export function displayLocation(location: string): string {
  const raw = (location || '').trim();
  if (!raw || isGenericLocation(raw)) return 'Local não informado';
  return raw;
}

const BRL_RE =
  /R\$\s*(\d{1,3}(?:\.\d{3})*(?:,\d{2})?|\d+(?:,\d{2})?)(?:\s*(?:-|–|—|a)\s*R?\$?\s*(\d{1,3}(?:\.\d{3})*(?:,\d{2})?|\d+(?:,\d{2})?))?/i;
const USD_RE =
  /(?:US\$|USD)\s*([\d.,]+)(?:\s*(?:-|–|—|a)\s*(?:US\$|USD)?\s*([\d.,]+))?/i;

/**
 * Extrai o salário de um texto (título/descrição). Só retorna quando há
 * valor numérico — "a combinar" sem número não conta como salário.
 */
export function extractSalary(text: string): string | undefined {
  const source = text || '';
  const brl = source.match(BRL_RE);
  if (brl) {
    const from = brl[1];
    const to = brl[2];
    return to ? `R$ ${from} – R$ ${to}` : `R$ ${from}`;
  }
  const usd = source.match(USD_RE);
  if (usd) {
    const from = usd[1];
    const to = usd[2];
    return to ? `US$ ${from} – US$ ${to}` : `US$ ${from}`;
  }
  return undefined;
}

export interface InferredJobAttributes {
  isPcd?: boolean;
  contractType?: 'Estágio' | 'Jovem Aprendiz' | 'CLT' | '';
  shift?: 'Diurno' | 'Matutino' | 'Vespertino' | 'Noturno' | '';
}

/** Normaliza um salário vindo da API da fonte (número, "R$ 2.000", "$50k"...). */
export function formatSalaryValue(
  value: string | number | null | undefined,
): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return undefined;
    return `R$ ${Math.round(value).toLocaleString('pt-BR')}`;
  }
  const text = String(value).trim();
  if (!text) return undefined;
  const extracted = extractSalary(text);
  if (extracted) return extracted;
  // Número puro ("2000", "2.500") de fonte brasileira: trata como R$.
  if (/^\d{1,3}(?:\.\d{3})*(?:,\d{2})?$/.test(text)) {
    return `R$ ${text}`;
  }
  return undefined;
}

/** Infere PCD, contrato e turno do título + descrição da vaga. */
export function inferJobAttributes(title: string, description: string): InferredJobAttributes {
  const text = `${title || ''}\n${description || ''}`;
  const norm = normalizeText(text);
  const titleNorm = normalizeText(title);
  const result: InferredJobAttributes = {};

  // Detecção de vaga PCD ampla (2026-12-15): além de "PCD" e "pessoa
  // com deficiência", os portais anunciam como vaga afirmativa/
  // inclusiva/exclusiva para pessoas com deficiência, cota/lei de
  // cotas, reabilitado do INSS e "deficiente" no título. Sem isso,
  // vaga PCD de verdade ficava fora do filtro PCD.
  if (
    /\bpcd\b/.test(norm) ||
    /pessoas? com deficiencia/.test(norm) ||
    /reabilitad[oa] (do|pelo) inss/.test(norm) ||
    /lei de cotas|cota (para )?(pcd|deficiente|pessoas? com deficiencia)/.test(norm) ||
    /(vaga|oportunidade|processo seletivo|banco de talentos) (afirmativa|inclusiva|exclusiva)[^.]{0,60}(deficiencia|deficiente|inclusao)/.test(
      norm,
    ) ||
    /\bdeficientes?\b/.test(titleNorm)
  ) {
    result.isPcd = true;
  }

  // "Estágio" só quando é estágio de fato: no título (estágio/estagiário)
  // ou em expressão forte da descrição ("vaga de estágio", "programa de
  // estágio"). Uma menção solta ("mentoria de estagiários", "experiência
  // em estágio") não basta — e vaga sênior/pleno nunca é estágio.
  const isSeniorTitle =
    /\b(senior|sr|pleno|especialista|gerente|coordenador|coordenadora|lider|tech lead|arquiteto|arquiteta|diretor|diretora|supervisor|supervisora)\b/.test(
      titleNorm,
    );
  const isEstagioTitle = /\bestag(io|iario|iaria)\b/.test(titleNorm);
  const isEstagioStrong =
    /(vaga|programa|oportunidade) de est[aá]gio|est[aá]gio em|estagi[aá]rio\(a\)|para estagi[aá]rios|est[aá]gio na [aá]rea/.test(
      norm,
    );

  if (/jovem aprendiz/.test(norm) || /\baprendiz\b/.test(norm)) {
    result.contractType = 'Jovem Aprendiz';
  } else if (!isSeniorTitle && (isEstagioTitle || isEstagioStrong)) {
    result.contractType = 'Estágio';
  } else if (/\bclt\b/.test(norm)) {
    result.contractType = 'CLT';
  } else {
    result.contractType = '';
  }

  if (/noturno/.test(norm) || /turno da noite/.test(norm) || /horario noturno/.test(norm)) {
    result.shift = 'Noturno';
  } else if (/vespertino/.test(norm) || /turno da tarde/.test(norm) || /horario da tarde/.test(norm)) {
    result.shift = 'Vespertino';
  } else if (/matutino/.test(norm) || /turno da manha/.test(norm) || /horario da manha/.test(norm)) {
    result.shift = 'Matutino';
  } else if (/diurno/.test(norm) || /turno do dia/.test(norm) || /horario comercial/.test(norm)) {
    result.shift = 'Diurno';
  } else {
    result.shift = '';
  }

  return result;
}

/** Enriquece uma vaga com salário e atributos inferidos (sem sobrescrever valores já existentes). */
export function enrichJobInfo(
  title: string,
  description: string,
  existingSalary?: string,
): { salary?: string } & InferredJobAttributes {
  return {
    salary: existingSalary || extractSalary(`${title}\n${description}`),
    ...inferJobAttributes(title, description),
  };
}

// ---------------------------------------------------------------------------
// Atualização automática da lista de vagas (Vagas)
// ---------------------------------------------------------------------------

/**
 * Chave estável de identidade de uma vaga entre buscas sucessivas.
 * Não usa o `id` da vaga: as vagas vindas via Gemini recebem um id com
 * `Date.now()` a cada busca (`${source}-gemini-${Date.now()}-${i}`), então
 * o mesmo anúncio teria um id diferente a cada atualização e pareceria
 * "novo" sempre. Fonte + título + empresa + URL não mudam entre buscas
 * do mesmo anúncio.
 */
export function jobIdentityKey(job: {
  source: string;
  title: string;
  company: string;
  url: string;
}): string {
  return [
    normalizeText(job.source),
    normalizeText(job.title),
    normalizeText(job.company),
    (job.url || '').trim().toLowerCase(),
  ].join('|');
}

/**
 * Vagas do resultado novo que não estavam no resultado anterior (comparadas
 * pela chave estável). A primeira busca nunca tem "vagas novas": sem
 * resultado anterior, tudo é novidade e nada é destacado.
 */
export function detectNewJobs<T extends {
  source: string;
  title: string;
  company: string;
  url: string;
}>(
  previousKeys: ReadonlySet<string> | null,
  jobs: readonly T[],
): T[] {
  if (!previousKeys) return [];
  return jobs.filter((job) => !previousKeys.has(jobIdentityKey(job)));
}

/**
 * Texto relativo em pt-BR para "atualizado há...": "agora", "há 30 s",
 * "há 1 min", "há 12 min". Nunca mostra data/hora absoluta — a ideia é
 * só dizer há quanto tempo a lista foi renovada.
 */
export function formatUpdatedAgo(updatedAt: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - updatedAt) / 1000));
  if (seconds < 10) return 'Atualizado agora';
  if (seconds < 60) return `Atualizado há ${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  return minutes === 1 ? 'Atualizado há 1 min' : `Atualizado há ${minutes} min`;
}

/**
 * Milissegundos da data de publicação de uma vaga (`publishedAt` em ISO
 * `YYYY-MM-DD`). Sem data, vale 0 — a vaga vai para o fim da ordem por
 * recência. Usado pelo feed vazio (mais recentes primeiro).
 */
export function publishedAtMs(job: { publishedAt?: string }): number {
  if (!job.publishedAt) return 0;
  const ms = Date.parse(job.publishedAt);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Data de publicação de uma vaga no formato brasileiro DD/MM/AAAA
 * (ex.: 09/12/2026). `publishedAt` vem em ISO `YYYY-MM-DD`; a conversão é
 * por texto (sem `Date`) para não deslocar o dia com fuso horário.
 * Sem data ou com formato inesperado, devolve o valor original.
 */
export function formatJobDate(publishedAt?: string): string {
  if (!publishedAt) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(publishedAt.trim());
  if (!match) return publishedAt;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/** Quantos meses uma vaga pode ter para continuar no feed. */
export const RECENCY_MONTHS = 3;

/**
 * Início do dia de N meses atrás (calendário, com o dia limitado aos dias
 * do mês de destino — ex.: 31/05 menos 3 meses vira 28/02, não 03/03).
 */
export function monthsAgoStartMs(months: number, now: Date = new Date()): number {
  const targetMonth = now.getMonth() - months;
  const targetYear =
    now.getFullYear() + Math.floor(targetMonth / 12);
  const month = ((targetMonth % 12) + 12) % 12;
  const daysInMonth = new Date(targetYear, month + 1, 0).getDate();
  const day = Math.min(now.getDate(), daysInMonth);
  return new Date(targetYear, month, day, 0, 0, 0, 0).getTime();
}

/**
 * Verdadeiro só quando a vaga tem data de publicação conhecida e ela é
 * mais antiga que `months` meses. Sem data (ou data inválida), a vaga
 * fica — não descartamos vaga por falta de data.
 */
export function isJobOlderThanMonths(
  job: { publishedAt?: string },
  months: number = RECENCY_MONTHS,
  now: Date = new Date(),
): boolean {
  const ms = publishedAtMs(job);
  if (ms <= 0) return false;
  return ms < monthsAgoStartMs(months, now);
}

/* ------------------------------------------------------------------ */
/* Alertas de vagas (cliente e servidor usam a MESMA regra)            */
/* ------------------------------------------------------------------ */

/** Menor salário numérico de "R$ 2.000 – R$ 3.000" (0 quando não há valor). */
export function parseSalaryMin(salary: string | undefined): number {
  if (!salary) return 0;
  const first = salary.split(/[–-]/)[0] ?? '';
  const digits = first
    .replace(/[^\d.,]/g, '')
    .replace(/\./g, '')
    .replace(',', '.');
  const value = Number(digits);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

/** Tamanho do prefixo comum entre duas palavras. */
function commonPrefixLength(a: string, b: string): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

/**
 * true quando a vaga casa com os critérios do alerta (cargo, localidade,
 * salário mínimo). Mesma regra usada pelo servidor no envio de e-mails e
 * pelo cliente na checagem durante a atualização automática do feed.
 *
 * O termo casa quando aparece no texto da vaga ou quando compartilha um
 * radical com uma palavra dele ("estágio" casa com "estagiário",
 * "contábil" com "contabilidade") — sem isso, o alerta de "Estágio TI"
 * nunca encontraria as vagas de "Estagiário de TI".
 */
export function jobMatchesAlert(
  job: {
    title: string;
    company: string;
    description: string;
    location: string;
    workMode: string;
    salary?: string;
  },
  alert: { query: string; location: string; minSalary: number },
): boolean {
  const haystack = normalizeText(
    `${job.title} ${job.company} ${job.description}`,
  );
  const words = haystack.split(' ').filter(Boolean);
  const terms = normalizeText(alert.query)
    .split(/\s+/)
    .filter((t) => t.length > 1);
  for (const term of terms) {
    if (haystack.includes(term)) continue;
    // Radical: termo e palavra compartilham ao menos 4 letras no início.
    const stemMatch =
      term.length >= 4 &&
      words.some(
        (w) => w.length >= 4 && commonPrefixLength(w, term) >= 4,
      );
    if (!stemMatch) return false;
  }
  if (alert.location.trim()) {
    if (!locationMatchesForJob(job.location, job.workMode, alert.location)) {
      return false;
    }
  }
  if (alert.minSalary > 0) {
    const salary = parseSalaryMin(job.salary);
    if (salary === 0 || salary < alert.minSalary) return false;
  }
  return true;
}
