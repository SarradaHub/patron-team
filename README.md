# Fila de Times ⚽

> Um navegador organiza a pelada: a fila, os times e o resultado ficam neste aparelho.

## 🌟 Destaques

- A fila é por ordem de chegada. As setas ↑ e ↓ trocam um jogador de lugar com o vizinho, na fila de linha e na de goleiros.
- **Formar times** monta times completos até a fila não fechar mais um.
- Agende a partida e grave o resultado no card da partida atual, no topo da aba Fila.
- O único motivo de indisponível é **Cansado**. O card Indisponíveis mostra quem está cansado e **Liberar cansaço** devolve o jogador ao fim da fila.
- O substituto é escolhido numa lista na ordem da fila.
- **Nível técnico** = gols + assistências + 3 × vitórias + empates, somado em todas as rodadas. Só leitura.
- **Bloquear time** tira um time em campo da próxima sugestão e do rebalanceamento.
- **Rebalancear** ordena os jogadores dos times em campo desbloqueados pelo nível técnico e distribui um para cada time, em rodízio. Pede dois times em campo desbloqueados.
- Um jogo finalizado pode ser corrigido no Histórico (**Editar jogo**): gols, assistências, eventos e resultado. A fila não gira de novo.
- O app abre só para a conta de administrador. A conta nasce no painel do Supabase. O único **Sair** fica no cabeçalho e esquece só essa sessão.
- **Importar backup** pede confirmação e recusa um arquivo que não seja três listas.

## ℹ️ Visão geral

A Fila de Times serve para uma pelada, num celular ou notebook. Os jogadores esperam numa fila, o app forma os times e grava o resultado no IndexedDB daquele navegador. Sem internet, a noite continua.

Em **Nuvem**, o botão **Enviar estatísticas da rodada** envia uma cópia (jogadores, times, partidas, rodadas e estatísticas) para a nuvem. A nuvem não substitui o aparelho: o restore local é um arquivo JSON. Com o Supabase configurado, o app pede Entrar (e-mail e senha) antes de abrir. Não há cadastro no app. O navegador fica nessa sessão até **Sair**; sem internet, o último admin que entrou naquele aparelho continua com o app aberto. Sair não apaga a pelada local.

As funções `export-snapshot` e `sync-pelada` só aceitam a conta com `app_metadata.role = 'admin'` no Supabase Auth. Para tornar uma conta admin, no SQL Editor: `update auth.users set raw_app_meta_data = raw_app_meta_data || '{"role":"admin"}' where email = '...';`. Desligue o cadastro público em Authentication → Sign In / Providers.

### ✍️ Onde está no ar

O site publicado está em [paulogrell.github.io/patron-team](https://paulogrell.github.io/patron-team/).

## 🚀 Uso

1. Em **Entrada rápida de jogador**, digite o nome e clique em **Adicionar**.
2. No card **Times**, clique em **Formar times**.
3. Clique em **Agendar próxima partida** e, no card da partida atual, grave **Com camisa venceu**, **Sem camisa venceu** ou **Empate**. O botão fica desligado enquanto já houver uma partida agendada.
   - Os dois primeiros times se chamam **Com camisa** e **Sem camisa**; os da espera aparecem como **Time C**, **Time D**… Quem fica em campo mantém o nome, e o time que entra assume o nome de camisa livre (se ficou o Com camisa, o novo vira Sem camisa).
4. No time em campo, **Bloquear time** e **Desbloquear time** alternam na hora.
5. **Rebalancear** pede confirmação e fica desligado até haver dois times em campo desbloqueados.

Histórico, Nuvem e Manutenção ficam em blocos recolhíveis no fim da aba Fila. As abas de estatísticas baixam um CSV que abre no Excel em português (separador `;`).

Se a fila for curta demais para o próximo jogo, a partida termina e o aviso diz que a próxima partida não foi criada.

No empate:

- **A fila de espera não forma um time** (jogadores dos times em espera + soltos na fila de linha, sem Só goleiro, abaixo de **Jogadores por time**): o app pergunta quem venceu. O escolhido fica em campo e o outro time vai para o fim da fila. O próximo jogo segue a regra da vitória: o time em espera é completado pela fila e enfrenta quem ficou. Sem time em espera, quem ficou aguarda **Formar times**. O resultado continua Empate nas estatísticas e o histórico mostra quem ficou.
- **Há um time completo esperando**: o app pergunta qual lado volta à fila na frente. Os dois saem.
- **Há dois ou mais times esperando**: os dois saem e os dois primeiros da espera jogam.

**Importar backup** pede confirmação. Um arquivo que não tenha as listas `players`, `teams` e `matches` é recusado e a noite local fica. **Limpar cache local**, em Manutenção, também pede confirmação. Um backup antigo com jogadores lesionados entra com eles como cansados. Se outra aba ainda estiver aberta, o aviso diz que a limpeza termina quando essas abas fecharem.

## ⬇️ Instalação

Abra o [site](https://paulogrell.github.io/patron-team/) num navegador atual. Fora do localhost, o cache offline precisa de HTTPS.

## 🛠️ Desenvolvimento

```bash
git clone git@github.com:SarradaHub/patron-team.git
cd patron-team
npm install
npm test
npm run dev
```

O workflow [`.github/workflows/deploy-gh-pages.yml`](.github/workflows/deploy-gh-pages.yml) publica `dist/` no GitHub Pages a cada push em `main`.

Variáveis de ambiente, quando a nuvem estiver configurada:

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
```

Quem é admin fica no Supabase Auth (`app_metadata`), não em variável do site.

Os nomes do cliente também estão em [`.env.example`](.env.example).

## 💭 Feedback

Achou um erro ou quer uma mudança? Abra um issue em [SarradaHub/patron-team](https://github.com/SarradaHub/patron-team/issues).

## Licença

MIT
