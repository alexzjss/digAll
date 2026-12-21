---
name: digAll
description: Feed editorial em tela cheia, feito para leitura rápida e exploração contínua.
colors:
  black: "#000000"
  surface: "#0E0E10"
  raised: "#17181D"
  text: "#FFFFFF"
  muted: "rgba(255,255,255,0.70)"
  news: "#FF4D4D"
  paper: "#7C5CFF"
  video: "#FFB800"
  book: "#2ED3A0"
  music: "#1DB954"
typography:
  headline:
    fontFamily: "Fraunces Variable, Georgia, serif"
    fontSize: "clamp(28px, 8vw, 44px)"
    fontWeight: 600
    lineHeight: 1.05
    letterSpacing: "-0.035em"
  passage:
    fontFamily: "Fraunces Variable, Georgia, serif"
    fontSize: "clamp(21px, 5.6vw, 34px)"
    fontWeight: 500
    lineHeight: 1.1
  body:
    fontFamily: "Inter Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 500
    lineHeight: 1.45
  label:
    fontFamily: "Inter Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 700
    lineHeight: 1.2
rounded:
  card: "0px mobile"
  sheet: "22px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "14px"
  lg: "22px"
  xl: "32px"
---

# Sistema visual do digAll

## Direção

O feed é uma sequência editorial de cartões em tela cheia. No celular, o conteúdo sangra até as bordas, sobre preto, sem moldura. Fotos reais preenchem o cartão; quando não há imagem, uma capa tipográfica com degradê da categoria e ruído sutil ocupa o lugar. Nenhuma imagem é fabricada.

O topo translúcido combina stories do digest, abas e sequência. Cada cartão tem manchete, resumo, motivo, metadados verdadeiros e uma rail de ações. O digest abre como stories com progresso, navegação por toque e conclusão; **Para você** continua como feed infinito.

## Paleta

O preto `#000` é a base dos cartões e da navegação; a leitura usa `#0E0E10`. Texto branco e scrims mantêm contraste sobre fotos. As cores de categoria aparecem apenas em chips, anéis, progresso e selos:

| Categoria | Cor |
|---|---|
| Notícias | `#FF4D4D` |
| Papers | `#7C5CFF` |
| Vídeos | `#FFB800` |
| Livros | `#2ED3A0` |
| Música | `#1DB954` |

Selos nunca criam prova social. O contador de curtidas vem do ranking; leitores só aparecem com pelo menos três pessoas distintas em 24 horas. Stories em desenvolvimento usam fontes reais.

## Tipografia

Fraunces variável (eixo `opsz` alto; peso 600–700) para manchetes e trechos; Inter variável para interface, resumos, metadados e navegação. As fontes são empacotadas localmente via `@fontsource-variable`.

- Manchete: `clamp(28px, 8vw, 44px)`, line-height 1.05, máximo de quatro linhas.
- Títulos longos reduzem um nível antes de cortar ou ocupar a rail.
- Corpo: 15–16px / 1.45; motivo: 13px em branco a 70%.
- Trechos de livros em Fraunces itálico.

## Layout responsivo

- **Celular:** cartão em 100dvh, sem borda; a imagem vai até as bordas. Stories ficam acima das abas, e a navegação fica no rodapé, considerando safe areas.
- **Rail:** fonte/favicons, gostei com contagem real, passo, ler, abrir original e compartilhar. Cada ação tem rótulo visível; fonte sem favicon usa a inicial.
- **Desktop (≥900px):** navegação vertical à esquerda, cartão 9:16 centralizado e rail fora dele.
- Topbar e navegação usam scrims/fundo translúcido; nenhum texto de leitura depende de cor de categoria sobre foto.

## Imagem, movimento e interação

- Fotos: `object-fit: cover`, scrim superior curto e scrim inferior até 88% de preto.
- Ken Burns: escala 1 → 1.06 em 12 segundos, apenas no cartão ativo.
- Sem foto: degradê radial do acento para preto e textura SVG sutil, com composição tipográfica central.
- Vídeos: thumbnail real em tela cheia; o toque substitui a thumbnail por um iframe `youtube-nocookie`.
- Digest: anel colorido até a conclusão, cinza depois; progresso por item, toque para avançar/voltar, segurar para pausar e swipe para baixo para fechar.
- Reações: swipe direita/esquerda, botões e toque duplo para curtir. A leitura abre uma sheet escura com imagem no topo.
- Descoberta: após intervalo aleatório de 9–15 itens, um card Thompson fica desfocado até ser revelado.

## Movimento e acessibilidade

Com `prefers-reduced-motion: reduce`, não há Ken Burns nem confete; o restante da interface permanece utilizável. Som e vibração são independentes, começam ligados e podem ser desligados no Perfil. Botões têm rótulos acessíveis, controles são operáveis por teclado quando aplicável e o texto mantém contraste sobre os scrims.

## Não fazer

- Não substituir fotos ausentes por imagens de banco ou ilustrações apresentadas como conteúdo.
- Não inventar leitores, curtidas ou fontes.
- Não usar as cores das categorias como fundo de toda a interface.
- Não remover a ação visível correspondente a um gesto.
