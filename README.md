# Calçada

Calçada portuguesa no navegador, assentada pedra por pedra. Escolha um desenho, digite um nome ou use uma imagem.

[Read in English](README.en.md) | **[Abrir a página](https://rodriguesz9.github.io/calcada/)**

![Pedras sendo assentadas até formar as ondas de Copacabana e a palavra Calçada](docs/calcada.webp)

## O que dá para fazer

- Usar seis desenhos: Copacabana, Rossio, Triângulos, Escama, Estrela e Xadrez.
- Escrever um texto de até 24 letras ou usar uma imagem. A imagem não sai do seu computador.
  Textos longos usam pedras menores, para continuar legíveis.
- Arrastar com o mouse ou o dedo sobre as pedras para trocar a cor de cada uma.
- Baixar em PNG (papel de parede em 3840 x 2160, celular, quadrado) ou em SVG.
- Copiar um link que refaz o desenho com as mesmas pedras. Imagens e pedras trocadas à mão não vão no link.

## Como funciona

Um calceteiro começa pelo contorno do desenho e segue a curva para dentro. O programa faz parecido:

1. **Desenho.** O padrão, o texto ou a imagem vira um mapa de pedra clara e pedra escura.
2. **Direção.** Para cada ponto, calcula a distância até a borda mais próxima e para que lado ela corre.
3. **Pedras.** Espalha pontos em fileiras paralelas às bordas e ajusta as posições em 20 rodadas, com um
   diagrama de Voronoi que mede distância em quadrado (Manhattan), girado na direção da borda.
   Por isso as pedras saem quase quadradas e acompanham a curva.
4. **Corte.** Cada região vira um polígono de 4 a 7 lados, com espaço para a junta, cortado na troca de cor.
   Nos testes, em média 97% ou mais da área de cada pedra fica na cor certa.

A base é o artigo de Alejo Hausner, [*Simulating Decorative Mosaics*](https://doi.org/10.1145/383259.383327)
(SIGGRAPH 2001). O código foi escrito do zero, sem bibliotecas, e o cálculo roda em um Web Worker para a página não travar.

## Rodar no seu computador

Precisa de um servidor local, porque o navegador não abre módulos direto do arquivo:

```sh
python3 -m http.server 8000
```

Depois abra `http://localhost:8000`.

Com Node 22 ou mais novo, sem instalar pacotes:

```sh
npm test
npm run render -- copacabana ondas.svg --stones 6000
```

## Usar o motor em outro projeto

```js
import { renderPattern, layStones, toSVG } from './src/engine/index.js';

const width = 1200, height = 750;
const mask = renderPattern('copacabana', width, height, {});
const result = layStones({ mask, width, height, stones: 6000, iterations: 20, seed: 1 });
const svg = toSVG(result);
```

A mesma semente (`seed`) gera sempre as mesmas pedras. `mask` é um `Uint8Array` com 0 para pedra clara e 1 para escura.

## Licença

Código sob [MIT](LICENSE). Fonte [Barlow](https://github.com/jpt/barlow) sob [SIL OFL 1.1](assets/BARLOW-OFL.txt).
