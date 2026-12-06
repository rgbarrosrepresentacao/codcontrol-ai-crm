# CodControl AI CRM — Relatório de status (05/12/2026)

Relatório para alinhar o próximo passo. Escrito pelo Claude (desenvolvedor), para o dono e para o ChatGPT.

## Contexto rápido

- **O sistema:** CRM com IA que vende pelo WhatsApp, com pagamento na entrega pela Logzz.
- **Onde roda:** em produção em codcontrolpro.bond (VPS Hostinger + Coolify, Supabase, Evolution API v2.3.8, OpenAI gpt-4o-mini).
- **Quem usa:** hoje só o dono. Ainda não há clientes reais.
- **Meta:** ligar o **primeiro anúncio** (Facebook/Instagram levando para o WhatsApp) em **06/12/2026, por volta das 15h**, assim que o sistema estiver pronto.
- **Primeiro produto:** Body Modelador DivaSlim. Preço normal R$ 139,99; promoção R$ 99,99, só liberada se a cliente pedir. Sem kits.

## O Pacote 1 foi concluído? **Sim.**

Tudo do Pacote 1 está publicado e foi testado em produção com o número de teste do dono. A única verificação que falta não dá para fazer sem anúncio: confirmar que o sistema grava de qual anúncio o cliente veio. Isso será conferido no primeiro anúncio.

### O que o Pacote 1 entregou

| Item | O que faz | Testado em produção |
|---|---|---|
| Correção dos bugs B1–B4, B7–B12 | Aviso de venda sem repetir; IA não fica muda por erro do classificador; retentativa responde o cliente; 2 áudios seguidos não se perdem; nome editado no CRM não se perde; horário de Brasília; mensagens do funil entram no histórico | ✅ |
| P0.2 Segurança do webhook | Mensagem sem a senha secreta é bloqueada (trava ligada) | ✅ (mensagem sem senha recebe 401) |
| P0.3 Ficha de Produto | Tela "Produtos". A ficha é a fonte oficial de preço, prazo, garantia, FAQ e objeções, e **vale mais que o manual da campanha**. Custo e código Logzz nunca vão para a IA | ✅ |
| Regra da promoção | Modo "só se o cliente pedir" (padrão) ou "anunciar", com datas de início e fim. Na 1ª reclamação de preço a IA defende o valor; se a cliente insistir, libera a promoção e já puxa para fechar o pedido | ✅ (139,99 → "tá caro" → valor defendido → "preço melhor" → 99,99) |
| P0.7 Regras de conduta | IA não diz que é humana, não inventa avaliação, desconto, estoque ou prazo | ✅ |
| Pedido de atendente | IA responde uma vez, para e avisa o dono no WhatsApp pessoal | ✅ |
| Pedido para parar (opt-out) | Para a IA e o follow-up, avisa o dono e fica em silêncio | ✅ |
| Kanban | Todas as etiquetas têm coluna: parar → Perdido; atendente → Atend. Humano; comprador → Fechado | ✅ |
| Velocidade | Resposta começa em menos de 1 segundo (antes esperava até 1 minuto) | ✅ |
| Origem do anúncio (B9) | Grava o anúncio de origem no contato | ⏳ falta o 1º anúncio real |

Qualidade: 41 testes automáticos passando, typecheck e build sem erros.

## Auditoria nova (05/12): o que ainda falta

### Achados importantes para o lançamento de amanhã

1. **O aviso de venda não mostra o preço combinado.** Agora existem 2 preços (139,99 e 99,99), e o aviso que chega para o dono mostra só nome, endereço e CPF. O dono não sabe por quanto lançar o pedido na Logzz. → **Corrigir antes do anúncio.**
2. **A venda não fica salva no sistema.** Ela só existe como uma mensagem no WhatsApp do dono. Se esse aviso falhar, a venda se perde e não há uma lista de pedidos. → **Corrigir antes do anúncio** (versão simples da tabela de pedidos).
3. **Não há confirmação final do pedido com a cliente.** A IA encerra quando o classificador marca "comprador", sem ler um resumo para a cliente ("Confere: nome, endereço, valor, pagamento na entrega?"). Pesquisas de mercado indicam que confirmar antes do envio reduz pedido recusado na porta. → **Fazer antes do anúncio.**
4. **Dados incompletos.** Se faltar número da casa ou CEP, o aviso sai mesmo assim e a IA se despede. → Marcar "DADOS INCOMPLETOS" no aviso e a IA pedir o que falta antes de encerrar.
5. **Prazo de entrega em branco na ficha.** A IA responde "vou confirmar com a equipe", o que esfria a venda. → **O dono preenche** na tela Produtos.

### Bugs da auditoria antiga que continuam abertos

| Bug | Problema | Prioridade |
|---|---|---|
| B13 | Envio pela Evolution sempre aparece como "sucesso", então falhas não aparecem | Média (fazer junto com os pedidos) |
| B14 | Foto com legenda: a IA lê só a legenda, não a foto (ex.: foto do comprovante ou da fachada) | Baixa |
| B15 | O funil é achado pelo nome da campanha; renomear a campanha desliga o funil | Baixa (não renomear campanhas por enquanto) |
| B16 | O indicador "Tempo de resposta" no painel é fixo (falso) | Baixa |
| B17 | 2 funções do banco não estão nas migrations do Git | Baixa |
| B18/B19 | Integração com a Logzz escrita, mas nunca usada; sincronização chamada do navegador com a chave | Faz parte do pedido automático (depende da documentação da Logzz) |

## Pesquisa na internet (resumo)

- **Pagamento na entrega:** plataformas como a Wati usam **confirmação do pedido pelo WhatsApp antes do envio**, para filtrar pedidos falsos e reduzir recusa na porta. Isso confirma os itens 3 e 4 acima.
- **Risco de bloqueio do número (Evolution/Baileys, não oficial):**
  - Número novo é o mais visado: aquecer por 2 a 4 semanas, com conversas de ida e volta, e pôr foto e nome no perfil antes.
  - Evitar mensagens iguais em massa.
  - O que mais pesa é a taxa de resposta: lead de anúncio que chama primeiro é bom para isso.
  - Com volume grande de anúncios, o caminho seguro é a API oficial da Meta. O código já tem o provedor Meta (item P1.7).
  - Cuidado com pacotes "anti-ban" de npm: houve um caso em 2026 que roubava a sessão. Não instalar nada assim.
- **Atendimento humano:** a boa prática é o atendente receber o histórico e o motivo. O aviso ao dono já vai, e o chat do CRM mostra o histórico.
- **Logzz:** não há guia oficial público sobre frustração. As reclamações públicas falam de pedido parado e de produto errado. Isso reforça guardar cada pedido com os dados certos (item 2).

Fontes: support.wati.io (confirmação de pedido COD), whapi.cloud/blog/how-to-avoid-whatsapp-ban-2026, mintlify.com/EvolutionAPI (boas práticas Baileys), blog.omnichat.ai e respond.io (agentes de IA no WhatsApp), reclameaqui.com.br (Logzz).

## Próximo passo proposto: "Pacote 2 — Pronto para anunciar" (até amanhã 15h)

Versão enxuta do antigo P0.4 + P0.5, **sem depender da API da Logzz**:

1. **Confirmação final do pedido:** quando a cliente decide comprar, a IA lê um resumo (produto, quantidade, valor combinado, nome, endereço completo, pagamento na entrega) e espera o "sim" antes de encerrar.
2. **Dados obrigatórios:** a IA só encerra com nome, CEP, rua, número, bairro e cidade. Se faltar algo, ela pede.
3. **Pedido salvo no sistema:** nova tabela de pedidos (um pedido por conversa, sem duplicar) e uma tela "Pedidos" simples, com o status "Lançar na Logzz", "Lançado", "Entregue" ou "Frustrado", que o dono marca na mão.
4. **Aviso de venda completo:** com valor combinado, se foi com promoção, quantidade, ponto de referência e link para o pedido no CRM.
5. **Falha de envio visível (B13).**

Tudo reversível e testado com o número de teste do dono.

### Tarefas do dono antes do anúncio

- [ ] Preencher o **prazo de entrega** na ficha do DivaSlim.
- [ ] Tirar valores de preço do **manual da campanha**: a ficha já manda nisso.
- [ ] Conferir o **número do WhatsApp do anúncio**: foto, nome comercial, número aquecido (já usado em conversas normais).
- [ ] Começar com **orçamento baixo** no 1º dia e acompanhar as conversas de perto.

### Depois do lançamento (ordem sugerida)

1. **Logzz automática (P0.5/P0.6):** enviar o pedido e receber o status. Precisa da documentação da API/webhook da Logzz.
2. **Painel de vendas e meta de R$ 10 mil (P2.1).**
3. **Atribuição de anúncio, cobertura por CEP, financeiro e margem, simulador de atendimento (P1.1, P1.2, P2.2, P2.5).**
4. **API oficial da Meta** quando o volume crescer (P1.7).
