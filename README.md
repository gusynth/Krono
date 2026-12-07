<p align="center">
  <img src="docs/readme/banner.svg" alt="Krono: foco, hábitos e revisão de estudos no computador" width="920" />
</p>

<p align="center">
  <a href="https://gusynth.github.io/Krono/"><code>site e preview</code></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/gusynth/Krono/releases"><code>baixar (windows)</code></a>
  &nbsp;·&nbsp;
  <a href="#compilar-e-rodar-no-cachyos-linux"><code>compilar no cachyos</code></a>
  &nbsp;·&nbsp;
  <a href="https://gusynth.github.io/Krono/privacidade.html"><code>privacidade</code></a>
  &nbsp;·&nbsp;
  <a href="LICENSE"><code>mit</code></a>
</p>

<p align="center">
  <img src="docs/readme/divider.svg" alt="" width="920" />
</p>

## :: origem

Eu comecei o Krono enquanto estudava programação no PC. Cansei de usar cronômetro em aba de navegador, sempre a um clique de sair do foco, e também não via sentido em instalar aplicativo pesado ou pagar mensalidade só para contar 25 minutos.

A saída foi fazer o meu próprio Pomodoro nativo para computador: leve, offline, com backup e uma estética bem opinativa que particularmente eu gosto muito, e assim nasceu o krono.

Com o uso diário o projeto foi amadurecendo. Ganhou hábitos ligados ao tempo real de foco, revisão de produção com terminal próprio, backup opcional direto no Google Drive e passou por uma reescrita nativa em Rust, para rodar rápido. No fim, percebi que o problema de manter constância é igual para qualquer pessoa estudando para prova, faculdade, concurso, idiomas, leitura ou código. Você não precisa saber nada de terminal para usar: abre, escolhe o tempo e foca.

```text
$ krono --status
versão:    1.0.1 Nocturne
núcleo:    rust + sqlite + tauri v2
interface: react 19 + typescript + fontes locais
dados:     100% locais no computador (drive opcional, zero telemetria)
release:   windows x64 · cachyos em validação
```

<p align="center">
  <img src="docs/readme/divider.svg" alt="" width="920" />
</p>

## :: por dentro do krono

<p align="center">
  <img src="docs/readme/foco.png" alt="Tela de foco do Krono com temporizador 16-bit e barra de contexto" width="920" />
  <br />
  <sub><code>foco</code> · cronômetro <code>krono.sys</code> em andamento, intenção do bloco e barra <code>:: contexto</code></sub>
</p>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/readme/producao.png" alt="Tela de produção com indicadores, terminal producao.sh e constância de 30 dias" />
      <br />
      <sub><code>produção</code> · <code>producao.sh</code>, 7 dias e constância em 30 dias</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/readme/perfil.png" alt="Tela de perfil com avatar 16-bit, revisão diária e constância" />
      <br />
      <sub><code>perfil</code> · avatar 16-bit, revisão diária e ritmo semanal</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/readme/habitos.png" alt="Tela de hábitos diários com ícones 16-bit e histórico de 28 dias" />
      <br />
      <sub><code>hábitos</code> · rotina diária, tempo vinculado e grade de 28 dias</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/readme/instalador.png" alt="Instalador nativo 16-bit do Krono para Windows" />
      <br />
      <sub><code>setup.exe</code> · instalador nativo em Rust com detecção de versão</sub>
    </td>
  </tr>
</table>

<table>
  <tr>
    <td width="280" align="center" valign="middle">
      <img src="docs/readme/bandeja.png" alt="Menu 16-bit krono.tray na bandeja do Windows" width="250" />
    </td>
    <td valign="middle">
      <strong><code>:: krono.tray</code> e <code>krono.notify</code></strong>
      <br /><br />
      No Windows, clicar com o botão direito no ícone da bandeja abre esse menu flutuante próprio no visual 16-bit do app, com contagem ao vivo, barra de 16 blocos, pausar/retomar e saída limpa.
      <br /><br />
      No Linux, o controle segue o menu nativo da bandeja. Quando o bloco termina, o <code>krono.notify</code> aparece no canto sem roubar o foco do teclado.
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/readme/divider.svg" alt="" width="920" />
</p>

## :: o que o krono faz hoje

### `krono.sys` · temporizador de foco

- **Quatro modos na mesma tela:** foco, pausa curta, pausa longa e foco livre (sem limite fixo).
- **Ritmo do seu jeito:** presets rápidos, presets salvos, ciclo visual em algarismos romanos (`I · II · III · IV`) e início manual por padrão, com ciclo automático opcional nos ajustes.
- **Intenção e contexto:** campo para anotar o que você vai estudar naquele bloco e barra inferior de contexto ligando o foco a um hábito e à sua meta diária global.
- **Presença no desktop:** progresso na barra de tarefas, atalho global para trazer a janela à frente, pausa automática ao bloquear a tela e recuperação se o app fechar no meio de um bloco.

### `krono.tray` e `krono.notify` · fora do caminho

- **Bandeja do sistema:** no Windows, o clique direito no ícone da bandeja abre um menu flutuante próprio no visual 16-bit do Krono, com tempo ao vivo, barra de 16 blocos, iniciar/pausar, avisos pendentes e saída limpa. No Linux, mantém o menu nativo da bandeja.
- **Aviso sem roubar teclado:** quando um foco ou uma pausa termina, o `krono.notify` aparece no canto da tela sem tirar o cursor do que você estava digitando, com som retrô opcional.

### `hábitos` · rotina ligada ao tempo real

- **Dois tipos de hábito:** hábitos de ação (marcação manual no dia) e hábitos de tempo, que acumulam minutos automaticamente quando você conclui um foco vinculado a eles.
- **Visual e histórico:** 8 ícones 16-bit góticos em branco puro, leitura de constância nos últimos 28 dias, ordenação manual e arquivamento sem apagar o histórico.

### `produção` e `producao.sh` · revisão honesta do seu tempo

- **Visão rápida:** quatro indicadores no topo (tempo concluído em 30 dias, sessões, ritmo recente e média por dia com foco), metas diárias e semanais e exportação em CSV.
- **Gráfico de 7 dias e mapa de 30 dias:** clique em qualquer barra dos últimos 7 dias para inspecionar os blocos daquele dia, com pico, média e dias ativos logo abaixo.
- **Terminal interativo `producao.sh`:** além dos botões normais, você pode consultar o histórico digitando comandos diretos como `dias`, `horarios`, `sessoes`, `metas`, `7d`, `30d` e `hoje`.

### `perfil` e `backup` · seus dados ficam com você

- **100% local e offline:** tudo fica salvo em um banco SQLite no seu computador. Sem conta obrigatória, sem rastreador, sem envio escondido. Os 16 avatares 16-bit também ficam empacotados no app.
- **Exportação manual:** gere e restaure arquivos `.krono-backup` quando quiser levar seus registros para outra máquina.
- **Google Drive opcional:** conecte sua conta direto pela aba Backup para manter uma cópia por instalação (Windows e Linux convivem sem sobrescrever um ao outro). O envio automático roda com o Krono aberto e com internet até uma vez por dia, e a restauração sempre mostra um resumo antes de trocar a base local.

### `setup` e pequenos detalhes

- **Instalador próprio no Windows:** feito em Rust com o mesmo visual 16-bit do Krono. Reconhece instalação limpa, atualização, reinstalação e downgrade, traz navegador de pastas estilo terminal e permite desinstalar direto pelo instalador preservando seus registros por padrão.
- **Estética sem ruído:** preto absoluto, bordas secas de 1px, fontes locais (`Jersey 15` e `JetBrains Mono`), suporte a movimento reduzido e um menu sarcástico (`krono.ctx`) se você clicar com o botão direito à toa pela janela.

<p align="center">
  <img src="docs/readme/divider.svg" alt="" width="920" />
</p>

## :: por baixo dos panos

| camada | o que roda |
| :--- | :--- |
| núcleo desktop | Rust + Tauri 2 (baixo uso de memória e inicialização rápida) |
| banco local | SQLite com WAL e rotação de backups automáticos |
| interface | React 19 + TypeScript + Canvas/SVG pixelado + fontes locais |
| instalador windows | executável nativo autocontido em Rust (`tao` + `wry`) |
| plataformas | Windows x64 (instalador próprio) e CachyOS Linux (binário nativo) |

<p align="center">
  <img src="docs/readme/divider.svg" alt="" width="920" />
</p>

## :: compilação, testes e manutenção

Os dados de estudo ficam no perfil local do aplicativo e podem ser levados de uma máquina para outra pelo formato `.krono-backup`.

<details>
<summary><strong>compilar no windows</strong></summary>

Com Node.js 22, Rust estável e os [pré-requisitos do Tauri para Windows](https://v2.tauri.app/start/prerequisites/), rode na raiz do projeto:

```powershell
npm ci
npm run dist:win
```

O instalador fica em `artifacts/experimental` ou `artifacts/packages`, conforme a versão.

Para checar tipos, lint e testes locais:

```powershell
npm run typecheck
npm run lint
npm run test:unit
npm run test:rust
```

</details>

<details>
<summary><strong>compilar e rodar no cachyos (linux)</strong></summary><a name="compilar-e-rodar-no-cachyos-linux"></a>

A edição Nocturne está disponível primeiro para Windows x64. A build pública do CachyOS segue em validação.

Para compilar localmente, instale Node.js 22, Rust estável e os [pré-requisitos do Tauri para Linux](https://v2.tauri.app/start/prerequisites/), incluindo WebKitGTK 4.1, ALSA e o suporte de bandeja.

```bash
npm ci
npm run dist:cachyos
./src-tauri/target/release/krono
```

</details>

<details>
<summary><strong>configurar o google drive (mantenedores)</strong></summary>

Configure um projeto no Google Cloud uma única vez. Ative a [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com), ajuste a tela de consentimento para a permissão `drive.file` e crie um cliente OAuth do tipo **App para computador**. Se o projeto ainda estiver em modo de teste, adicione seu e-mail como usuário de teste. Use o mesmo cliente OAuth nas compilações de Windows e Linux para que as duas plataformas enxerguem as mesmas cópias.

Defina `KRONO_DRIVE_CLIENT_ID` e `KRONO_DRIVE_CLIENT_SECRET` no ambiente da compilação para habilitar **backup -> conectar google drive**. Para quem usa o app compilado, basta conectar e autorizar no navegador.

Rodando com `npm run dev`, também dá para usar **backup -> usar configuração de teste** e apontar para o JSON baixado do Google Cloud. Mantenha esse JSON fora do repositório. No Linux, a sessão gráfica precisa oferecer um cofre compatível com Secret Service e estar desbloqueada.

O Drive guarda um arquivo por instalação. O backup automático roda com o Krono aberto e com internet até uma vez por dia. A restauração começa em **buscar cópias no drive -> revisar cópia** e pede confirmação antes de substituir os dados locais.

</details>

<p align="center">
  <img src="docs/readme/divider.svg" alt="" width="920" />
</p>

## :: licença e marca

O código do Krono usa a [licença MIT](LICENSE). O nome, o monograma, os avatares, os sons e as capturas originais seguem os [termos dos recursos visuais](ASSETS_LICENSE.txt). Fontes e bibliotecas de terceiros estão listadas em [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).
