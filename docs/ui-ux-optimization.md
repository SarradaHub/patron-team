## Estado implementado (Sistema Compartilhado)

O layout segue o protótipo do Sistema Compartilhado. Onde esta especificação diverge, vale o que está no app:

- **Nuvem:** o primário é **Enviar estatísticas da rodada**. **Importar backup** é outline. **Baixar jogadores**, **Presença de hoje** e os demais utilitários ficam em `Mais opções da rodada` (`<details>`).
- **Limpar cache local** saiu da Nuvem e fica no bloco recolhível **Manutenção**, junto de **Limpar referências**. O modal continua `alertdialog` com foco inicial em **Cancelar**.
- **Sair** existe só no cabeçalho.
- Histórico, Nuvem e Manutenção são blocos `<details>` no fim da aba Fila. A Nuvem abre sozinha quando o envio pede login.
- **Formar times** é o primário do card Times; **Agendar próxima partida** é outline; **Rebalancear** é ghost.
- O único indisponível é **Cansado**, num card próprio com **Liberar cansaço**.
- No celular, o card de entrada rápida dá lugar à barra fixa `mobile-quick-add`, e o card da partida some quando não há partida agendada.

## 1. Hierarquia na rodada viva (placar vs. Adicionar)

- **Diagnóstico:** Com a partida ativa, os botões sólidos de resultado (Time A, Time B, Empate) competem diretamente com o verde primário (`#1a7f37`) de **Adicionar**. Como a atenção visual é atraída por múltiplos blocos de alto contraste simultâneos, quem ainda está cadastrando jogadores atrasados na fila vê primeiro o placar e perde o ponto focal da tarefa atual.
- **Decisão de design:** **Apenas uma ação primária sólida dominante por contexto operacional.** O peso visual dos botões de resultado passa a ser condicionado ao estado da partida (`idle` / `scheduled` vs. `running` / `paused`): na montagem da fila, o formulário de adição lidera; com o cronômetro rodando ou partida em curso, o placar assume o protagonismo e **Adicionar** recua para secundário.
- **Especificação visual:**
  - **Estado `montagem` (sem partida ativa ou cronômetro parado em `00:00`):**
    - `Adicionar` (e `Formar todos os times possíveis` quando há fila suficiente): **Primário sólido** (`background: var(--color-primary)` / `#1a7f37`, `color: var(--color-on-primary)`).
    - Botões de resultado (`Time A`, `Time B`, `Empate`): **Secundário outline** (`background: transparent`, `border: 1px solid var(--color-border)`, texto com cor semântica azul/vermelho/neutro em `--color-text`).
  - **Estado `em_jogo` (partida iniciada / cronômetro ativo):**
    - `Time A` / `Time B` / `Empate`: **Primário contextual** (`background: var(--color-team-a)` azul, `var(--color-team-b)` vermelho, `var(--color-surface-strong)` neutro).
    - `Adicionar` (no card de Controles): **Secundário outline** (`border: 1px solid var(--color-primary)`, `color: var(--color-primary)`), recuperando peso sólido apenas quando o input de nome recebe foco (`:focus-within`).

```css
/* Exemplo de tokens e transição de peso por estado do container */
[data-match-phase="setup"] .btn-add-player {
  background: var(--color-primary); /* #1a7f37 */
  color: var(--color-on-primary);
}
[data-match-phase="setup"] .btn-match-outcome {
  background: transparent;
  border: 1px solid var(--color-border);
  color: var(--color-text);
}
[data-match-phase="live"] .btn-add-player:not(:focus-within) {
  background: transparent;
  border: 1px solid var(--color-primary);
  color: var(--color-primary);
}
```

- **Especificação de interação:**
  - Ao clicar em **Agendar próxima partida** ou iniciar o cronômetro (5, 10, 15 min ou customizado), o `data-match-phase` alterna para `live` automaticamente.
  - Se não houver partida ativa, o card central exibe o estado vazio apontando para Controles e os botões de resultado permanecem ocultos (não apenas desabilitados), evitando ruído.
  - Quando o usuário foca o campo de nome em Controles durante `live`, o botão **Adicionar** ao lado do input volta temporariamente a sólido (`:focus-within`), garantindo clareza sem roubar atenção do placar no resto do tempo.
- **Especificação mobile:** No viewport `< 1024px`, o card da partida ativa fica no topo apenas quando `matchState !== 'empty'`. Se não houver partida em andamento, o bloco de entrada rápida de jogador sobe para a primeira dobra, eliminando a rolagem até Controles.
- **Riscos e trade-offs:** Alternar o peso visual de um mesmo botão pode causar leve estranhamento se mudar bruscamente; mitigar mantendo a mesma posição, dimensões (`min-height: 44px`) e rótulo, variando apenas preenchimento e borda.

---

## 2. Bloco de nuvem com 6 ações de mesmo peso (limpar cache junto de rotina)

- **Diagnóstico:** Expor **enviar**, **importar**, **baixar jogadores**, **presença de hoje** e **limpar cache** com o mesmo tratamento visual lado a lado viola a diferenciação de risco e aumenta a probabilidade de deslizes (*slips*) em toque rápido no celular. Uma ação destrutiva irreversível (apagar a noite local) nunca deve compartilhar a mesma superfície visual de rotinas de backup.
- **Decisão de design:** Aplicar **divulgação progressiva** e separação de zona de risco: manter apenas as 2 ações de sincronização frequentes visíveis no bloco de nuvem, agrupar utilitários de lista em um menu/disclosure (`<details>`) e isolar **Limpar cache** como ação **terciária discreta** na base do bloco, exigindo modal com confirmação explícita.
- **Especificação visual:**
  - **Visíveis na superfície (rotina):** `Enviar backup` (**Secundário outline**, neutro) e `Importar backup` (**Secundário outline**, neutro).
  - **Agrupadas em `<details>` ("Mais ações da rodada"):** `Baixar jogadores` e `Presença de hoje` (**Terciário ghost** em lista vertical com `min-height: 44px` e `gap: 8px`).
  - **Isolada ao final ("Zona de risco" / rodapé do bloco):** `Limpar cache local` (**Terciário ghost** com texto em `var(--color-danger-text)` apenas no hover/foco, sem fundo vermelho e sem borda sólida na tela principal).
  - **Dentro do modal de confirmação:** Botão de confirmação é **Destrutivo sólido** (`background: var(--color-danger)`, `color: var(--color-on-danger)`) e o botão de saída é **Secundário outline** (`Cancelar`).
- **Especificação de interação:**
  - Clicar em `Limpar cache local` abre o modal com `role="alertdialog"`, foco inicial preso no botão **Cancelar** (nunca no destrutivo), fechamento via `Escape` ou clique no botão `Cancelar` / `×`.
  - Pressionar `Enter` no modal **não** dispara a limpeza (pois o foco inicial está em `Cancelar` e `onKeyDown` bloqueia `Enter` no formulário destrutivo).
  - Após confirmar, o estado local é zerado e um *toast* no canto superior direito confirma `"Cache local da noite limpo"`.
- **Especificação mobile:** No `< 1024px`, o bloco de nuvem permanece na parte inferior da rolagem (abaixo da fila e dos times), com os botões em largura total (`width: 100%`, `min-height: 44px`) e espaçamento mínimo de `12px` antes de `Limpar cache local` para evitar toque acidental com o polegar.
- **Riscos e trade-offs:** Ocultar `Baixar jogadores` e `Presença de hoje` dentro de `<details>` adiciona 1 toque para acessá-los; aceitável porque são ações pontuais (início/fim da pelada), não de ciclo contínuo.

---

## 3. Mobile: Controles no fim da rolagem

- **Diagnóstico:** Empurrar toda a coluna de Controles para o fim da rolagem abaixo de `1024px` obriga o organizador a cruzar partida, filas e times toda vez que um jogador chega atrasado durante a pelada. Misturar entrada rápida (frequente) com configurações da rodada e nuvem (raras) penaliza o fluxo principal no celular.
- **Decisão de design:** Desmembrar a coluna **Controles** no mobile usando **divulgação progressiva**: extrair o campo rápido de adicionar jogador para uma barra fixa inferior (ou topo contextual) e manter as configurações de time (`tamanho`, `Formar todos os times possíveis`, `Rebalancear`, `Nuvem`) na parte inferior da página.
- **Especificação visual:**
  - **Barra fixa inferior (`mobile-quick-add`) em `< 1024px`:** Fundo `var(--color-surface)` (cartão branco/escuro conforme tema), borda superior `1px solid var(--color-border)`, sombra leve `var(--shadow-sticky)`.
  - Input de texto com `font-size: 16px` (previne zoom automático no iOS), `min-height: 44px`, placeholder `"Nome do jogador..."`, chip/toggle compacto `Gol` (`44×44px`) para "Só goleiro" e botão `Adicionar` (`min-height: 44px`, mínimo `44px` de largura).
- **Especificação de interação:**
  - **Posição e altura:** `position: sticky; bottom: 0; z-index: 20;` com altura total de `60px` (`padding: 8px 12px` + `env(safe-area-inset-bottom)`), garantindo alvos ≥ `44px`.
  - **Comportamento no scroll e teclado:** A barra permanece ancorada na base da viewport durante toda a rolagem da aba **Fila e partidas** (oculta nas abas de Estatísticas). Ao digitar e pressionar `Enter` ou tocar em `Adicionar`, o jogador entra na fila FIFO, o campo limpa mantendo o foco se o usuário quiser cadastrar em sequência, e um *toast* no topo direito confirma `"Jogador X entrou na fila"`.
  - Para não duplicar o formulário, o card de entrada em Controles no fim da página fica oculto abaixo de `1024px` (`display: none`), mantendo lá apenas tamanho do time, `Formar todos os times possíveis`, `<details>` de `Rebalancear` e `Nuvem`.

```tsx
/* Snippet JSX pontual para a barra rápida mobile (< 1024px) */
{activeTab === 'operacao' && (
  <form className="mobile-quick-add" onSubmit={handleAddPlayer}>
    <input
      type="text"
      value={name}
      onChange={(e) => setName(e.target.value)}
      placeholder="Adicionar à fila..."
      aria-label="Nome do jogador"
    />
    <button
      type="button"
      aria-pressed={goalkeeperOnly}
      onClick={() => setGoalkeeperOnly((v) => !v)}
      className="btn-toggle-gk"
    >
      Gol
    </button>
    <button type="submit" className="btn-add-player">
      Adicionar
    </button>
  </form>
)}
```

- **Especificação mobile:** Ordem completa reestruturada na seção de entregáveis adicionais abaixo.
- **Riscos e trade-offs:** Uma barra fixa de `60px` reduz levemente a área útil vertical em telas pequenas e exige `padding-bottom: 76px` no container principal para que o último item da página (`Limpar cache local`) não fique encoberto pela barra.

---

## 4. Confirmação repetida de resultado

- **Diagnóstico:** Exigir um modal de confirmação a cada resultado registrado (Time A, Time B ou empate) interrompe o fluxo de 10–15 partidas seguidas na noite e gera fadiga de confirmação, levando o organizador a clicar mecanicamente sem ler. Como o registro de placar é uma transição de estado local totalmente reversível, o bloqueio prévio é desnecessário.
- **Decisão de design:** Adotar **modelo híbrido**: substituir o modal de confirmação do resultado padrão por **execução imediata + *toast* com ação `Desfazer`** (janela de 6 segundos), mantendo modal obrigatório **apenas** quando houver desempate manual ou ação destrutiva irreversível.
- **Especificação visual:**
  - **Toast com Desfazer (canto superior direito):** Fundo `var(--color-surface-elevated)`, borda `1px solid var(--color-border)`, texto em `14px` nomeando o evento (ex.: `"Vitória do Time A registrada"`), e botão inline **Terciário ghost/link** `Desfazer` (`min-height: 44px` de área clicável, cor `var(--color-primary)` ou `var(--color-accent)`) + botão fechar `×`.
- **Especificação de interação:**
  - Ao tocar em `Time A`, `Time B` ou `Empate`: o sistema salva um *snapshot* do estado anterior (`prevMatch`, `prevQueue`, `prevStats`) em memória, aplica o resultado imediatamente, avança a fila/próxima partida e exibe o *toast* com `Desfazer` por `6000ms` (pausando o timer do toast no hover/foco).
  - Clicar em `Desfazer` restaura exatamente o *snapshot* anterior (placar, fila FIFO e estatísticas da rodada) e exibe confirmação `"Resultado desfeito"`.
  - **Exceção que mantém modal:** Quando o empate acionar o fluxo de **Desempate** (escolha manual de quem fica em campo) ou quando o usuário editar/excluir uma partida já finalizada em Estatísticas.
- **Especificação mobile:** No `< 1024px`, o *toast* aparece no topo direito sem cobrir o cabeçalho do placar (`top: 12px; right: 12px; max-width: calc(100vw - 24px)`), com botão `Desfazer` de pelo menos `44×44px` à direita do texto.
- **Riscos e trade-offs:** Um toque acidental no placar dispara a rotação da fila por alguns segundos antes do usuário notar; o *snapshot* único resolve 100% dos erros imediatos, mas se o usuário registrar dois resultados seguidos sem olhar, apenas o último fica no `Desfazer` de nível único (mitigável mantendo histórico de desempate/edição no modal de partida já existente).

---

## Entregáveis adicionais

### A. Tabela consolidada de hierarquia de botões

| Nível | Estilo Visual | Tokens CSS sugeridos | Quando usar | Exemplos concretos na tela |
| :--- | :--- | :--- | :--- | :--- |
| **Primário** | Sólido, alto contraste | `bg: var(--color-primary)` (`#1a7f37`), `text: var(--color-on-primary)` | Ação principal única do contexto atual | `Adicionar` (em montagem); `Time A` / `Time B` / `Empate` (em jogo); `Formar todos os times possíveis` (com fila pronta) |
| **Secundário** | Contorno (*outline*), fundo transparente | `bg: transparent`, `border: 1px solid var(--color-border)`, `text: var(--color-text)` | Ações frequentes ou alternativas que não devem competir com a primária | `Agendar próxima partida`, `Cronômetro (5/10/15)`, `Enviar backup`, `Importar backup`, `Cancelar` (em modais) |
| **Terciário** | *Ghost* / texto sem borda fixa | `bg: transparent`, `border: none`, `text: var(--color-text-muted)` | Ações utilitárias, opcionais ou de baixa frequência | `Baixar jogadores`, `Presença de hoje`, `Rebalancear` (em `<details>`), `Desfazer` (no toast), `Limpar cache local` (na base do bloco) |
| **Destrutivo** | Sólido vermelho **apenas em modal**; contorno/ghost vermelho na tela | Tela: `border: 1px solid var(--color-danger)` / Modal: `bg: var(--color-danger)` | Exclusões e ações irreversíveis | Tela: ícone/botão `Excluir` jogador ou time; Modal: `Limpar noite local`, `Excluir jogador` |

---

### B. Nova ordem mobile proposta (`< 1024px`)

1. **Cabeçalho compacto (Tema + Nome da rodada + Abas):** Mantém contexto e troca de modo sem alterar a URL (`/`).
2. **Faixa do cronômetro (quando ativo):** Visibilidade imediata do tempo restante no topo sem rolar.
3. **Partida em campo + Placar (quando houver partida ativa ou agendada):** Atende quem está apitando/controlando o jogo no primeiro toque; se estiver vazia, é ocultada para não ocupar a primeira dobra.
4. **Times em campo e próximos:** Logo abaixo da partida para conferir quem entra a seguir e usar bloqueio de time.
5. **Fila de espera (FIFO + sub/cansado):** Acesso direto à ordem de chegada e substituições durante o intervalo.
6. **Controles restantes (Tamanho do time, Formar times, `<details>` Rebalancear, Nuvem):** Configurações e rotinas raras ficam no fim, pois a entrada de jogadores foi resolvida pela barra fixa.
7. **Barra fixa inferior (`mobile-quick-add`):** Mantém `Adicionar jogador` + `Só goleiro` sempre a 1 toque do polegar em qualquer ponto da rolagem.

---

### C. Recomendação sobre confirmação de resultado

- **Recomendação:** **Híbrido (Ação imediata + Toast com `Desfazer` de 6s para resultados diretos; Modal apenas para Desempate e edição retroativa).**
- **Critério objetivo de decisão:**
  1. **É 100% reversível com 1 clique (`snapshot` em memória)?** → Executar imediatamente sem modal e oferecer `Desfazer` no *toast* (`Time A`, `Time B`, `Empate` simples).
  2. **Exige decisão manual extra ou altera dados históricos sem `snapshot` trivial?** → Abrir modal (`Desempate` manual, edição de partida finalizada, `Limpar cache local`).

---

### D. Reorganização do bloco de nuvem e texto exato do modal

- **Visível direto no card Nuvem:** `Enviar backup` e `Importar backup` (lado a lado em desktop; empilhados no mobile, estilo **Secundário outline**).
- **Dentro de `<details>` (`"Mais opções da rodada"`):** `Baixar jogadores` e `Presença de hoje` (**Terciário ghost**).
- **Onde vive "Limpar cache":** Isolado abaixo de um divisor (`<hr />`) no rodapé do bloco de Nuvem, com rótulo **`Limpar cache local`** em estilo **Terciário ghost** (sem preenchimento vermelho).
- **Texto exato do modal de confirmação (sem "OK"):**
  - **Título:** `Limpar noite local?`
  - **Corpo:** `Isso apaga a fila, os times formados e os resultados desta rodada salvos apenas neste navegador. Se você não enviou um backup para a nuvem, esses dados serão perdidos.`
  - **Botão Secundário (foco inicial):** `Cancelar`
  - **Botão Destrutivo (vermelho sólido):** `Limpar noite local`

---

### E. Checklist de validação testável (Desktop e Mobile)

- [ ] **Hierarquia em `setup` vs. `live`:** Sem partida ativa, `Adicionar` é o único botão verde sólido (`#1a7f37`) visível em Controles; ao iniciar partida, `Time A`/`Time B`/`Empate` assumem preenchimento sólido e `Adicionar` passa a *outline* até receber foco.
- [ ] **Offline-first:** Desligar a rede no DevTools e executar todo o fluxo (adicionar, formar times, agendar, cronômetro, registrar resultado, desfazer, limpar cache) sem erros ou bloqueios de rede.
- [ ] **Nuvem e zona de risco:** `Limpar cache local` não aparece com a mesma cor/borda de `Enviar backup` e `Importar backup`; `Baixar jogadores` e `Presença de hoje` abrem dentro de `<details>`.
- [ ] **Acessibilidade do modal destrutivo:** Abrir `Limpar cache local`, verificar foco inicial no botão `Cancelar`, confirmar que `Enter` não apaga os dados, confirmar que `Tab` circula apenas dentro do modal e que `Escape` fecha o modal devolvendo o foco ao gatilho.
- [ ] **Alvos de toque e iOS (Mobile `< 1024px`):** Todos os botões, toggles (`Gol`), itens de `<details>` e `Desfazer` no *toast* medem ≥ `44×44px`; campo de texto da barra fixa tem `font-size: 16px` sem causar zoom no Safari iOS.
- [ ] **Barra fixa e scroll (Mobile):** A barra `mobile-quick-add` permanece visível ao rolar a aba **Fila e partidas**, desaparece nas abas de Estatísticas e não encobre o botão `Limpar cache local` no fim da página.
- [ ] **Toast com Desfazer:** Registrar resultado atualiza placar/fila imediatamente e exibe toast no canto superior direito por 6s; clicar em `Desfazer` restaura exatamente a fila, times e estatísticas anteriores.
- [ ] **Temas e URL:** Alternar tema claro/escuro valida contraste de todos os estados (sólido, outline, ghost, destrutivo) usando apenas tokens existentes, mantendo a URL sempre em `/` nas 3 abas.