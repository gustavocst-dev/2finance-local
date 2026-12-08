# 2finance

**Aplicativo web para organizar suas contas, planejar gastos e acompanhar despesas compartilhadas.**

Esta é a edição para experimentar o 2finance no seu computador, com dados fictícios.

## Sobre o projeto

O 2finance começou quando eu e minha companheira estávamos nos preparando para o casamento. Entre as contas do mês, as parcelas do imóvel e o dinheiro que queríamos separar para emergências, ficava difícil saber quanto já tínhamos comprometido e quanto ainda dava para guardar.

Desenvolvi o app para reunir essas informações e facilitar decisões como planejar uma compra maior, acompanhar os vencimentos e manter uma reserva. A experiência funciona tanto para quem organiza as finanças sozinho quanto para duas pessoas que querem cuidar de despesas em comum.

## Como funciona

| Espaço | O que você acompanha |
| --- | --- |
| **Meu espaço** | Suas contas, movimentações, orçamento e planos pessoais. |
| **Nosso espaço** | Despesas e compromissos em comum, com informações de quem pagou e como o gasto foi dividido. A outra pessoa entra por convite e os registros pessoais ficam no espaço de cada titular. |

### Contas e despesas do dia a dia

- **Painel mensal** — acompanhe entradas, despesas pagas, valores a pagar e saldo do mês. Os cartões de moradia, projetos e cartão de crédito são resumos calculados a partir dos registros do app. A visão de fatura agrupa despesas pelo mês de vencimento.
- **Lançamentos** — registre receitas, despesas e transferências entre contas. Organize as movimentações por categoria e acompanhe o status de pagamento, as recorrências e as parcelas.
- **Contas financeiras** — organize os saldos por conta ou carteira e registre transferências entre elas.

### Planejamento

| Área | O que você pode fazer |
| --- | --- |
| **Orçamento Mensal** | Definir limites por categoria e comparar o planejado com o realizado. |
| **Caixinhas & Simulador** | Separar dinheiro para uma meta ou reserva de emergência, acompanhar os aportes e simular cenários de economia. |
| **Imóveis** | Acompanhar compromissos do imóvel, como parcelas da entrada e outras despesas, com datas e situação de pagamento. |
| **Comparadores** | Colocar propostas lado a lado, avaliar opções por critérios escolhidos e registrar a decisão. |
| **Projetos** | Montar o orçamento de um casamento, viagem ou reforma, organizar despesas e contratos, acompanhar parcelas e vincular caixinhas ao objetivo. |

Em **Projetos**, o resumo diferencia o valor planejado, o contratado, o pago, o que falta pagar e o que já foi guardado. A agenda reúne parcelas e vencimentos. É possível vincular despesas existentes ou agendar parcelas a partir do projeto. Os compromissos agendados aparecem no financeiro como os mesmos lançamentos que você acompanha pelo projeto.

### Assistente e importação de extratos

O assistente interpreta pedidos em linguagem natural. Por exemplo, a mensagem “Gastei R$ 85 no mercado” pode virar um rascunho de lançamento para conferir. Também dá para anexar um extrato, revisar as movimentações identificadas e escolher o que importar. O 2finance só grava as movimentações depois da confirmação.

O assistente combina um interpretador local com integração opcional ao Gemini. Arquivos OFX estruturados podem ser processados localmente para montar a prévia.

## Design e desenvolvimento assistido por IA

Desenhei a direção visual no Adobe Illustrator, com foco em facilitar a leitura de saldos, vencimentos e parcelas. Na interface, mantive a distinção entre as áreas pessoal e compartilhada ao registrar e consultar movimentações.

Usei o Google AI Studio e o ChatGPT como apoio no planejamento, na programação e na revisão. O trabalho seguiu um ciclo de desenvolvimento incremental:

1. Definir a necessidade, as regras de negócio e os critérios de aceitação.
2. Implementar cada parte com requisitos e restrições explícitos.
3. Revisar o código, corrigir problemas e testar o comportamento com dados fictícios.
4. Verificar regressões em fluxos como login, movimentações, saldos e permissões antes de integrar cada mudança.

## Arquitetura e tecnologias

| Camada | Tecnologias e responsabilidades |
| --- | --- |
| **Interface** | React, TypeScript, Vite e Tailwind CSS. |
| **Servidor** | Node.js e Express. O servidor fornece a API e serve a interface compilada em produção. |
| **Persistência** | JSON para desenvolvimento local e PostgreSQL via Supabase para execução com banco de dados. |
| **Assistente e extratos** | Interpretador financeiro local, integração opcional com Gemini e ferramentas de leitura de arquivos, incluindo PDF.js. |

A API valida as permissões da sessão antes de acessar registros pessoais ou compartilhados. Os valores monetários são representados em centavos inteiros para preservar a precisão dos cálculos. O projeto inclui testes de autenticação, autorização, isolamento de dados, persistência e regressão.

### Onde fica o código

| Caminho | Conteúdo |
| --- | --- |
| [`src/`](src/) | Telas, componentes, tipos e comunicação com a API. |
| [`server/`](server/) | Autenticação, rotas, lógica financeira, integração com o banco e testes. |
| [`supabase/`](supabase/) | Migrações e permissões do banco de dados. |

## Rodar localmente

Com Node.js e Bun instalados, execute na raiz do repositório:

```bash
bun install --frozen-lockfile
npm run dev
```

Abra [http://127.0.0.1:3000](http://127.0.0.1:3000) e crie uma conta fictícia. Os dados ficam no arquivo `data/database.json` da sua cópia. O assistente local e a importação estruturada de OFX estão disponíveis sem chave. A integração com o Gemini é opcional. Para habilitá-la, copie [`.env.example`](.env.example) para `.env` e configure uma chave própria. Use exemplos fictícios para experimentar essa integração.

```bash
npm run lint
npm run build
```

O primeiro comando verifica os tipos TypeScript, e o segundo compila a interface.
