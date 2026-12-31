// Aulas da Área de Membros. Gerado a partir dos tutoriais (videos-reels/tutoriais).
// youtubeId null = aula ainda não publicada no YouTube (aparece como "Em breve").

export type Aula = { n: number; youtubeId: string | null; menu: string; title: string; duration: string; summary: string; steps: string[] }
export type Modulo = { title: string; subtitle: string; lessons: Aula[] }

export const MODULOS: Modulo[] = [
    {
        "title": "Primeiros passos",
        "subtitle": "Conecte, cadastre e coloque a IA para vender",
        "lessons": [
            {
                "n": 1,
                "youtubeId": "wPZXTWTEuMQ",
                "menu": "WhatsApp",
                "title": "Como Conectar o WhatsApp a uma IA que Atende e Vende Sozinha (Passo a Passo)",
                "duration": "02:01",
                "summary": "O menu WhatsApp liga o seu número ao CodControl, para as mensagens dos clientes chegarem no CRM e a IA poder atender.",
                "steps": [
                    "No menu da esquerda, no grupo \"Canais\", clique em \"WhatsApp\".",
                    "Clique no botão verde \"Nova conexão\", no canto de cima, à direita.",
                    "Na janela que abrir, em \"Tipo de conexão\", escolha \"QR Code (Conexão via Celular)\".",
                    "Em \"Nome da conexão\", escreva um nome qualquer para você reconhecer o número. Exemplo: Vendas.",
                    "Clique em \"Criar e conectar\". Na hora aparece um QR Code na tela.",
                    "Pegue o celular que tem o WhatsApp do número que você quer conectar:"
                ]
            },
            {
                "n": 2,
                "youtubeId": "K60_fjCw3gc",
                "menu": "Produtos",
                "title": "Cadastre Seu Produto e a IA Responde Tudo Sobre Ele no WhatsApp",
                "duration": "02:31",
                "summary": "A ficha do produto é de onde a IA tira tudo o que pode falar para o cliente: preço, promoção, prazo, garantia, ofertas e respostas. A IA só afirma o que está na ficha e nunca inventa.",
                "steps": [
                    "No menu da esquerda, no grupo \"Inteligência Artificial\", clique em \"Produtos\".",
                    "Clique no botão verde \"Novo produto\", no canto de cima, à direita.",
                    "Preencha o \"Nome do produto\" (é o único campo obrigatório).",
                    "Em \"Campanha ligada\", escolha a campanha onde a IA vai usar essa ficha. Se ainda não tiver campanha, pode deixar \"Nenhuma\" e ligar depois (crie a campanha no menu \"Campanhas\").",
                    "Em \"O que é o produto\" e \"Benefícios\", explique o produto com as suas palavras.",
                    "Coloque o \"Preço normal\". Se tiver promoção, coloque o \"Preço promocional\" e escolha \"Como a IA usa a promoção\":"
                ]
            },
            {
                "n": 3,
                "youtubeId": "SDiTLQp-5Es",
                "menu": "Campanhas",
                "title": "Como Criar uma Campanha de Vendas no WhatsApp com IA (Manual de Vendas)",
                "duration": "02:03",
                "summary": "A campanha diz para a IA COMO vender um produto (o jeito de conversar e os passos até fechar o pedido). Cada produto tem a sua campanha, e todas podem usar o mesmo WhatsApp. A frase que o cliente manda (frase de gatilho) é o que faz a IA saber qual campanha usar.",
                "steps": [
                    "No menu da esquerda, no grupo \"Inteligência Artificial\", clique em \"Campanhas\".",
                    "Clique no botão verde \"Nova campanha\", em cima, à direita.",
                    "\"Nome do Produto/Persona\": coloque o nome da campanha (de preferência o nome do produto).",
                    "\"Frase de Gatilho\": escreva a mensagem que o cliente manda quando clica no seu anúncio (ex: \"Quero a Escova Turbo\"). Use a mesma frase da mensagem automática do anúncio.",
                    "\"Selecione o WhatsApp\": escolha o número onde a IA vai atender. Só aparecem números conectados (menu \"WhatsApp\") ou da API Oficial.",
                    "\"Instrução da IA\": escreva o jeito de vender: o nome da vendedora, o tom da conversa (simples, carinhoso, mensagens curtas) e os passos até fechar o pedido. Não precisa colocar preço, prazo ou garantia aqui: isso vem da ficha do produto."
                ]
            },
            {
                "n": 4,
                "youtubeId": "4tNZRvhtJAM",
                "menu": "Atendente IA",
                "title": "Atendente Virtual com IA no WhatsApp – Configure Nome, Voz e Jeito de Falar",
                "duration": "01:57",
                "summary": "Em \"Atendente IA\" você define como a IA conversa com os clientes: o nome da atendente, o jeito de falar, a voz dos áudios e as regras gerais. As regras gerais valem para todas as campanhas. O jeito de vender cada produto fica em \"Campanhas\" e os fatos do produto (preço, prazo, garantia) ficam em \"Produtos\".",
                "steps": [
                    "No menu da esquerda, no grupo \"Inteligência Artificial\", clique em \"Atendente IA\".",
                    "\"Como a IA é paga\": a IA usa créditos para responder. Você pode recarregar Créditos CodControl (o jeito mais fácil, sem configurar nada) ou usar a sua própria chave da OpenAI. Clique em \"Abrir Créditos de IA\" para cuidar disso.",
                    "No cartão \"Configuração geral\", o botão no canto de cima mostra \"IA ligada\" ou \"IA desligada\". Clique nele para ligar ou desligar a IA (essa mudança já fica salva na hora).",
                    "\"Nome da atendente\": coloque o nome que a IA vai usar (ex: Carla).",
                    "\"Jeito de falar\": escolha Profissional, Amigável, Casual ou Formal. Para vender pelo WhatsApp, Amigável costuma funcionar bem.",
                    "\"Idioma\": Português (Brasil)."
                ]
            },
            {
                "n": 5,
                "youtubeId": "YUtw-zA2GhQ",
                "menu": "Chat ao Vivo",
                "title": "Chat ao Vivo – Acompanhe e Assuma as Conversas da IA no WhatsApp",
                "duration": "02:08",
                "summary": "No \"Chat ao Vivo\" você vê, em tempo real, todas as conversas da IA com os clientes no WhatsApp. Você pode só acompanhar, ou entrar na conversa e responder você mesmo.",
                "steps": [
                    "No menu da esquerda, no grupo \"Vendas\", clique em \"Chat ao Vivo\".",
                    "Do lado esquerdo fica a lista de conversas, as mais recentes em cima. A bolinha verde com um número mostra quantas mensagens você ainda não leu.",
                    "Use as abas em cima da lista para filtrar: \"Todas\", \"Não lidas\", \"Minhas\" (as conversas que uma pessoa assumiu) e \"IA\" (as que a IA está atendendo). Também dá para procurar pelo nome ou número em \"Buscar conversas...\".",
                    "O selinho na foto do cliente mostra quem está atendendo: \"AI\" = a IA está respondendo; \"H\" = uma pessoa assumiu a conversa.",
                    "Clique numa conversa para abrir. A faixa lá em cima mostra \"IA Ativa — respondendo automaticamente\" quando a IA está cuidando da conversa.",
                    "Clique em \"Assumir\" (botão roxo no topo da conversa). A IA pausa só nessa conversa e a faixa muda para \"Você está atendendo — IA pausada\"."
                ]
            },
            {
                "n": 6,
                "youtubeId": "POSVZPRWpBM",
                "menu": "Pedidos",
                "title": "Pedidos com Pagamento na Entrega (COD) Organizados no WhatsApp – Pronto para a Logzz",
                "duration": "01:55",
                "summary": "Em \"Pedidos\" ficam todas as vendas que a IA fechou no WhatsApp (e as vendas pagas por link), com os dados do cliente prontos para lançar na Logzz.",
                "steps": [
                    "No menu da esquerda, no grupo \"Vendas\", clique em \"Pedidos\".",
                    "Lá em cima ficam três números: \"A lançar na Logzz\" (pedidos que ainda faltam lançar), \"Vendido\" (total vendido) e \"Recebido\" (o que já foi entregue e pago).",
                    "Use os botões de situação para filtrar: \"Lançar na Logzz\", \"Lançado\", \"Entregue\", \"Frustrado\", \"Aguardando pagamento\", \"Pago (link)\", \"Cancelado\" e \"Todos\".",
                    "Cada pedido mostra o produto, o valor (e se foi preço normal ou com promoção), o nome do cliente, o WhatsApp, o endereço completo com CEP, a referência e a preferência de entrega que a IA pegou na conversa.",
                    "Clique em \"Copiar dados para a Logzz\" e cole os dados lá na Logzz para criar o pedido.",
                    "Quer conferir a conversa com o cliente? Clique em \"Abrir conversa\"."
                ]
            }
        ]
    },
    {
        "title": "Organizar e automatizar",
        "subtitle": "Deixe o CRM trabalhando por você",
        "lessons": [
            {
                "n": 7,
                "youtubeId": "rdIJ_Zf2DdM",
                "menu": "CRM",
                "title": "CRM para WhatsApp – Veja Cada Cliente em Qual Etapa da Venda Está",
                "duration": "01:35",
                "summary": "O CRM é o lugar onde ficam todos os seus contatos, separados pela etapa da venda.",
                "steps": [
                    "No menu, em Vendas, clique em CRM.",
                    "Lá em cima você vê quantos contatos tem, quantos estão quentes, quantos esperam resposta e quantos já compraram.",
                    "Embaixo ficam as etapas da venda. A IA lê cada conversa e coloca o contato na etapa certa, sozinha.",
                    "Arraste a tela para o lado para ver todas as etapas: interessado, aguardando resposta, atendimento humano, fechado e perdido.",
                    "Passe o mouse em cima de um contato e aparecem os botões: apagar, abrir o chat, assumir a conversa e mover de etapa.",
                    "Quer mudar a etapa você mesmo? Escolha a nova etapa nesta janela. Você também pode arrastar o cartão com o mouse."
                ]
            },
            {
                "n": 8,
                "youtubeId": "d4JAxoHj-tw",
                "menu": "Conhecimento",
                "title": "A IA Manda Fotos, Vídeos e PDF do Produto Sozinha no WhatsApp – Veja Como",
                "duration": "01:19",
                "summary": "No Conhecimento você guarda fotos, vídeos e documentos que a IA manda sozinha para o cliente.",
                "steps": [
                    "No menu, em Inteligência Artificial, clique em Conhecimento.",
                    "Cada mídia tem uma explicação que ensina a IA quando mandar. Ela decide sozinha a hora certa.",
                    "Para começar, clique em Nova mídia.",
                    "Escolha o tipo: imagem, vídeo ou documento. Depois dê um nome, que só você vê.",
                    "Agora a parte mais importante: escreva quando a IA deve mandar. Por exemplo: envie quando a cliente pedir para ver o produto.",
                    "Escolha por qual número a IA vai mandar, e ligue a mídia a um produto, se quiser. Assim ela só vai para quem se interessou por ele."
                ]
            },
            {
                "n": 9,
                "youtubeId": "MxfWgw02LxU",
                "menu": "Histórico das regras",
                "title": "Mudou as Regras da IA e as Vendas Caíram – Veja Como Voltar Atrás",
                "duration": "01:02",
                "summary": "Mudou as regras da IA e as vendas caíram? Calma! O Histórico das regras guarda tudo.",
                "steps": [
                    "No menu, em Inteligência Artificial, clique em Histórico das regras.",
                    "Toda vez que você muda o manual de vendas, as regras gerais ou o texto dos lembretes, o texto de antes fica guardado aqui.",
                    "Use esses botões para ver só os manuais, só as regras gerais ou só os lembretes.",
                    "Cada troca mostra o que mudou, o dia e a hora.",
                    "Clique em Ver texto antigo para ler como estava antes.",
                    "Gostou mais do texto antigo? Clique em Voltar a este texto e confirme. A IA passa a usar ele na hora, e o texto de agora também fica guardado, então dá para desfazer."
                ]
            },
            {
                "n": 10,
                "youtubeId": "-b6vgtHYZmY",
                "menu": "Follow-up",
                "title": "Follow-up Automático no WhatsApp – Traga de Volta o Cliente que Sumiu",
                "duration": "01:30",
                "summary": "A cliente parou de responder? O Follow-up manda um lembrete sozinho para trazer ela de volta.",
                "steps": [
                    "No menu, em Marketing, clique em Follow-up.",
                    "Os lembretes saem só pelo número oficial da Meta. Aqui você vê quantos foram enviados, quantas clientes responderam e se teve alguma falha.",
                    "Para começar, abra Configurações e ligue a chave Ativar Follow-up Automático.",
                    "Escolha quanto tempo esperar antes do primeiro lembrete, e quantos lembretes no máximo. Eles saem sempre dentro das 24 horas da última mensagem da cliente, que é quando a Meta deixa mandar mensagem livre.",
                    "Escolha o horário e os dias permitidos, para não acordar ninguém. Se quiser, marque só algumas etapas do CRM.",
                    "Depois escolha o tom da conversa e o objetivo, por exemplo: consultivo, para recuperar a venda."
                ]
            },
            {
                "n": 11,
                "youtubeId": "n8MSPE7mbRs",
                "menu": "Funis de Venda",
                "title": "Funil de Venda no WhatsApp – Fale com a Sua Voz e Deixe a IA Tirar as Dúvidas",
                "duration": "02:58",
                "summary": "O funil manda as mensagens na ordem certa (texto, áudio com a sua voz, foto e vídeo) e a IA tira as dúvidas do cliente.",
                "steps": [
                    "No menu, em Marketing, clique em Funis de Venda.",
                    "Clique em Novo funil, escolha um modelo pronto, dê um nome e clique em Criar funil. Ele nasce como rascunho e mostra o que falta completar.",
                    "Clique nas mensagens para trocar o texto. No áudio, clique em Gravar agora (ou Enviar arquivo): chega no WhatsApp como mensagem de voz.",
                    "Use o sinal de + para incluir foto, vídeo, Espera (até 23 horas), link ou uma pergunta de Sim ou Não, que a IA lê para escolher o caminho.",
                    "Use Simular a conversa para ver como o cliente recebe. Se ele tiver dúvida no meio, a IA responde; se quiser comprar, ela fecha o pedido.",
                    "Salve, ligue o funil, marque como Principal se quiser e clique em Testar no meu WhatsApp (cadastre seu número em Configurações)."
                ]
            },
            {
                "n": 12,
                "youtubeId": "SCMLHEs8yMQ",
                "menu": "Créditos de IA",
                "title": "Quanto Custa uma IA no WhatsApp – Créditos de IA Explicados de Forma Simples",
                "duration": "01:14",
                "summary": "A sua atendente de IA precisa de créditos para conversar. Vou te mostrar como ver o saldo e recarregar.",
                "steps": [
                    "No menu, em Conta, clique em Créditos de IA.",
                    "Aqui você escolhe como pagar a IA. O jeito mais fácil é usar os Créditos CodControl: não precisa configurar nada. Se você já tem conta na OpenAI, pode colar a sua própria chave.",
                    "Aqui fica o seu saldo, e mais ou menos quantas conversas ele dá. Ao lado, uma conta simples: cada conversa custa cerca de dez centavos.",
                    "Para recarregar, escolha um valor e clique em Recarregar. Pague com o mesmo e-mail da sua conta, que o saldo entra sozinho em poucos minutos.",
                    "Se o crédito acabar, a IA termina as conversas que já começou, e as novas ficam no Chat ao Vivo para você.",
                    "Em Últimos movimentos, você vê cada recarga e quanto a IA gastou."
                ]
            }
        ]
    },
    {
        "title": "Crescer as vendas",
        "subtitle": "Avisos, lucro, páginas e Instagram",
        "lessons": [
            {
                "n": 13,
                "youtubeId": "9OhoxbuRioU",
                "menu": "Vigia e avisos",
                "title": "Receba Alerta no WhatsApp Quando Algo Der Errado nas Suas Vendas",
                "duration": "01:37",
                "summary": "Quer saber na hora quando algo dá errado no seu CRM? O Vigia te avisa no WhatsApp.",
                "steps": [
                    "No menu, em Conta, clique em Vigia e avisos.",
                    "O CodControl confere tudo de cinco em cinco minutos. Primeiro, cadastre o seu WhatsApp de avisos em Configurações. Sem ele, os avisos não têm para onde ir.",
                    "Marque o Vigia. Ele avisa quando o número cai, quando as mensagens não saem, quando um pedido espera ser lançado na Logzz, ou quando a IA para por falta de saldo.",
                    "Marque também Avisar quando a IA não souber responder. Você recebe a pergunta da cliente com o link da conversa, e a IA continua vendendo.",
                    "Com o Sócio no WhatsApp, você manda uma mensagem ou um áudio e pergunta as vendas do dia, os pedidos e muito mais. Antes de mudar qualquer coisa, ele pede o seu OK.",
                    "O Resumo diário chega todo dia, no horário que você escolher, com as conversas, os pedidos e o lucro dos anúncios."
                ]
            },
            {
                "n": 14,
                "youtubeId": "cg1tLx0a26o",
                "menu": "Lucro por anúncio",
                "title": "Qual Anúncio Dá Lucro de Verdade – Lucro por Anúncio do Facebook e Instagram",
                "duration": "01:25",
                "summary": "Quer saber qual anúncio dá lucro de verdade? Vem comigo ver o Lucro por anúncio!",
                "steps": [
                    "No menu, em Marketing, clique em Lucro por anúncio.",
                    "Lá em cima, escolha o período: hoje, sete dias ou trinta dias. Os cartões mostram quanto você gastou em anúncios, quanto recebeu e o lucro.",
                    "Na tabela, cada anúncio aparece numa linha: o gasto, as conversas, os pedidos, os entregues e frustrados, e o lucro de cada um.",
                    "Para configurar, clique em Configurar. Primeiro vem a conta de anúncio, de onde sai o gasto. Ela aparece quando a API Oficial está conectada.",
                    "Depois, coloque o frete e as taxas de cada pedido entregue, e quanto você perde em cada pedido frustrado.",
                    "No item três, coloque o número do Pixel e marque Avisar as vendas. O recomendado é avisar quando o pedido for entregue: assim a Meta procura gente que recebe e paga."
                ]
            },
            {
                "n": 15,
                "youtubeId": "YCGgtLU1G-w",
                "menu": "Páginas de venda",
                "title": "Página de Vendas Pronta para o Seu Produto – Feita para Você Vender Mais",
                "duration": "01:11",
                "summary": "Precisa de uma página bonita para vender o seu produto? A gente faz para você.",
                "steps": [
                    "No menu, em Marketing, clique em Páginas de venda.",
                    "A página custa cem reais e fica pronta em até quatro dias, no endereço compramix ponto online. Clique em Pedir página.",
                    "Escolha o produto da sua ficha: o nome e as informações já entram sozinhos. Depois, escreva o que quer destacar na página.",
                    "Se quiser, diga as cores e o jeito da página, e mande até doze fotos do produto.",
                    "No botão de comprar, escolha Abrir meu WhatsApp e coloque o seu número. A cliente cai no WhatsApp com uma mensagem pronta, e a sua IA já sabe de qual produto ela veio.",
                    "Escolha o endereço da página e clique em Salvar pedido. O valor sai do seu saldo de créditos. Sem saldo, o pedido fica guardado até você recarregar."
                ]
            },
            {
                "n": 16,
                "youtubeId": "0lK8Fnfesk8",
                "menu": "Redes sociais",
                "title": "Agende Posts no Instagram e Ele Publica Sozinho no Horário Certo",
                "duration": "01:10",
                "summary": "Quer postar no Instagram sem esquecer? O CodControl publica sozinho, no horário que você escolher.",
                "steps": [
                    "No menu, em Marketing, clique em Redes sociais.",
                    "Primeiro, clique em Conectar Instagram e entre com a conta da loja. Ela precisa ser uma conta profissional: comercial ou criador de conteúdo.",
                    "Com a conta conectada, clique em Novo post.",
                    "Escolha o tipo: foto, carrossel ou reels. Depois, escolha a foto ou o vídeo.",
                    "Escreva a legenda. Sem ideia? Escreva o assunto aqui e clique em Escrever com IA. Confira o texto antes de postar.",
                    "Escolha Postar agora, ou Agendar, com o dia e a hora. Depois, clique em Agendar post."
                ]
            },
            {
                "n": 17,
                "youtubeId": "c2hUZlQxBiM",
                "menu": "Central Meta",
                "title": "Modelos de Mensagem do WhatsApp Oficial, Janela de 24 Horas e Custos Explicados",
                "duration": "01:29",
                "summary": "A Central Meta é o painel do seu número oficial do WhatsApp. Aqui você cria modelos de mensagem e vê os custos.",
                "steps": [
                    "No menu, em Canais, clique em Central Meta.",
                    "Na Visão geral, você vê as conversas abertas e quantos modelos você tem. Clique em Sincronizar dados para buscar tudo da Meta.",
                    "Na aba Templates ficam os seus modelos de mensagem, com a situação de cada um: aprovado, pendente ou rejeitado.",
                    "Para criar um modelo, abra Criar Template. Dê um nome e escolha o tipo. Aviso de pedido é mais fácil de aprovar e custa menos.",
                    "Escreva a mensagem. O campo entre chaves muda em cada envio, como o nome da cliente. Do lado, você vê como ela vai receber.",
                    "Confira tudo e clique em Enviar para a Meta aprovar. Em poucos minutos, o modelo aparece na aba Templates."
                ]
            }
        ]
    },
    {
        "title": "Número oficial e conta",
        "subtitle": "API Oficial, configurações e app",
        "lessons": [
            {
                "n": 18,
                "youtubeId": "gd7iDDQrz-8",
                "menu": "API Oficial",
                "title": "Como Conectar a API Oficial do WhatsApp (Meta) com IA Atendendo – Passo a Passo",
                "duration": "01:12",
                "summary": "A API Oficial liga o seu número ao WhatsApp oficial da Meta, com a IA atendendo. É rapidinho.",
                "steps": [
                    "No menu, em Canais, clique em API Oficial.",
                    "Escolha um dos dois jeitos. Usar o número do meu WhatsApp Business: o número continua no app do celular, e a IA atende junto.",
                    "Ou Usar um número novo: um número que não está em nenhum WhatsApp, só para a API Oficial.",
                    "Vai abrir uma janela do Facebook. Entre, escolha a empresa e o número, e confirme com o código que chega por SMS ou ligação. Não precisa copiar código nenhum.",
                    "Sobre o custo (correção do que o vídeo diz): a Meta dá 1.000 respostas grátis por mês em cada número. Passando disso, ou depois de 24 horas sem conversa, ela cobra por mensagem.",
                    "Já tem um aplicativo próprio na Meta? Use o Modo avançado. Se você não sabe o que é isso, pode ignorar."
                ]
            },
            {
                "n": 19,
                "youtubeId": "_QQ5-kwuu4Q",
                "menu": "Configurações",
                "title": "Receba um Aviso de Cada Venda no Seu WhatsApp – Configurações do CodControl",
                "duration": "01:01",
                "summary": "Nas Configurações, você ajusta o seu perfil, recebe um aviso de cada venda no seu WhatsApp e troca a senha.",
                "steps": [
                    "No menu, lá embaixo, na parte Conta, clique em Configurações.",
                    "Em Perfil, confira o seu nome e clique em Salvar perfil. O e-mail não pode ser trocado.",
                    "Quer saber na hora quando sai uma venda? Em Alertas de venda, clique para deixar Ligado.",
                    "Digite o seu WhatsApp pessoal, com DDD, só os números. Logo abaixo tem um exemplo do aviso que você vai receber.",
                    "Depois, clique em Salvar alertas. Pronto: cada venda que a IA fechar chega no seu celular.",
                    "Para trocar a senha, digite a nova senha em Segurança e clique em Trocar senha."
                ]
            },
            {
                "n": 20,
                "youtubeId": "BUks8aJzGTY",
                "menu": "Planos",
                "title": "Planos do CodControl – Um Plano Só com Tudo Liberado para Vender no WhatsApp",
                "duration": "01:05",
                "summary": "Nos Planos, você vê a sua assinatura e assina o CodControl. É um plano só, com tudo liberado.",
                "steps": [
                    "No menu, lá embaixo, na parte Conta, clique em Planos.",
                    "Aqui em cima aparece a situação da sua conta e até quando vai o seu teste grátis.",
                    "Importante: na hora de pagar, use o mesmo e-mail da sua conta. Assim, o acesso é liberado sozinho.",
                    "O CodControl Completo tem tudo: IA vendedora, CRM, API Oficial, follow-up, avisos de entrega e relatórios de lucro.",
                    "Para assinar, clique em Assinar agora. Dá para pagar com PIX ou cartão de crédito, com segurança.",
                    "Quer ter o seu próprio CodControl, com a sua marca? Veja o Sistema completo e clique em Falar no WhatsApp."
                ]
            },
            {
                "n": 21,
                "youtubeId": "mjdNaMr6ofk",
                "menu": "App no celular",
                "title": "Instale o App no Celular e Receba Aviso de Cada Mensagem e Venda na Hora",
                "duration": "01:11",
                "summary": "Com o app no celular, você recebe um aviso a cada mensagem nova e a cada venda, sem abrir o site.",
                "steps": [
                    "No menu, lá embaixo, na parte Conta, clique em APK para o celular.",
                    "No celular Android, toque em Baixar o app. Está no computador? Aponte a câmera do celular para este código.",
                    "Abra o arquivo baixado. Se o celular pedir, ligue Permitir desta fonte e toque em Instalar. Depois, entre com o seu e-mail e senha.",
                    "Agora, em Avisos neste aparelho, toque em Ligar avisos e aceite as notificações.",
                    "Pronto! Escolha o que quer receber: mensagens novas, vendas, ou os dois. Toque em Mandar aviso de teste para conferir.",
                    "Tem iPhone? Instale pelo navegador: no Safari, toque em Compartilhar e depois em Adicionar à Tela de Início."
                ]
            },
            {
                "n": 22,
                "youtubeId": "R-fTHR_cxos",
                "menu": "Área de Membros",
                "title": "Área de Membros – Todas as Aulas para Vender Mais no WhatsApp com IA",
                "duration": "00:55",
                "summary": "Na Área de Membros ficam as aulas em vídeo do CodControl, para você aprender no seu ritmo.",
                "steps": [
                    "No menu, lá embaixo, na parte Conta, clique em Área de Membros.",
                    "Do lado direito fica o Conteúdo do Curso, com todas as aulas em ordem e o tempo de cada uma.",
                    "Clique na aula que você quer ver. Ela abre aqui do lado.",
                    "Clique no play para assistir. Embaixo do vídeo tem o resumo da aula.",
                    "Descendo a lista, tem também o Mini curso Primeira Venda, com dicas para vender o seu primeiro produto.",
                    "E em Materiais de Estudo ficam os arquivos de apoio, quando houver."
                ]
            }
        ]
    },
    {
        "title": "Novidades",
        "subtitle": "As funções novas do CodControl",
        "lessons": [
            {
                "n": 23,
                "youtubeId": "8s-hBdPvk28",
                "menu": "Disparo para clientes",
                "title": "Disparo para Clientes – Mande Promoção pelo WhatsApp Oficial do Jeito Certo",
                "duration": "02:37",
                "summary": "Mande uma novidade ou promoção pelo seu número oficial da Meta para quem aceitou receber.",
                "steps": [
                    "No menu, em Marketing, clique em Disparo para clientes.",
                    "O envio sai só pelo número oficial da Meta: até 100 por dia e 1.000 a cada 30 dias, das 8h às 21h. A Meta cobra por mensagem (cerca de R$ 0,32).",
                    "Clique em Escrever nova mensagem. Onde colocar {nome}, entra o primeiro nome do cliente. Depois, Enviar para a Meta aprovar.",
                    "Aprovada, clique em Testar no meu número para ver como chega.",
                    "Escolha quem recebe: por etapa, por quem comprou ou não, por produto, ou a sua própria lista de números.",
                    "Confira quantos vão receber e o custo, marque que essas pessoas aceitaram receber e clique em Enviar.",
                    "Quem responder sair para de receber. Você também pode bloquear um número em Números bloqueados."
                ]
            },
            {
                "n": 24,
                "youtubeId": "mcOvNaxIgJ8",
                "menu": "Agenda",
                "title": "Agenda com IA – A Inteligência Artificial Marca Horários pelo WhatsApp",
                "duration": "01:51",
                "summary": "Para quem trabalha com horário marcado: a IA oferece o que está livre, marca, remarca e desmarca pela conversa.",
                "steps": [
                    "No menu, em Vendas, clique em Agenda.",
                    "Ligue a chave para a IA marcar horários sozinha.",
                    "Em Configurar, marque os dias, o horário de abrir e fechar e a pausa de almoço.",
                    "Cadastre os serviços e quantos minutos cada um dura, escolha quantas pessoas atende ao mesmo tempo e clique em Salvar.",
                    "Na aba Horários você vê o dia. Depois do atendimento, marque Compareceu; para cancelar, Desmarcar.",
                    "Cliente no balcão ou no telefone? Clique em Marcar horário. Vai folgar? Use Bloquear (folga)."
                ]
            },
            {
                "n": 25,
                "youtubeId": "CKtYptMvucc",
                "menu": "Testar minha IA",
                "title": "Modelos Prontos e Testar Minha IA – Deixe a Atendente Pronta em Minutos",
                "duration": "01:34",
                "summary": "Comece por um modelo do seu tipo de negócio e converse com a IA antes de ela falar com o cliente.",
                "steps": [
                    "No menu Atendente IA, clique em Modelos prontos.",
                    "Escolha o seu tipo de negócio: loja, salão e barbearia, clínica, ou gráfica e orçamentos.",
                    "Responda o básico (nome, serviços e preços, endereço, horários e pagamento) e clique em Salvar e testar.",
                    "Em Testar minha IA, escreva como se fosse o cliente. Nada é enviado no WhatsApp.",
                    "Não gostou? Clique em Responda assim, escreva do seu jeito e clique em Ensinar a IA.",
                    "Toque em Testar de novo para ver a resposta corrigida."
                ]
            },
            {
                "n": 26,
                "youtubeId": "_a5r4dKVPoM",
                "menu": "Direct do Instagram",
                "title": "IA no Direct do Instagram – Atenda e Venda Também pelo Instagram",
                "duration": "01:22",
                "summary": "A IA também atende pelo Direct. Em liberação: o menu aparece para você assim que a Meta aprovar.",
                "steps": [
                    "No menu, em Canais, clique em Direct do Instagram.",
                    "Clique em Ligar IA no Direct, entre na conta profissional da loja e deixe marcada a permissão de mensagens.",
                    "Escolha de qual número a IA copia o jeito de atender e marque os produtos que ela pode vender.",
                    "Clique em Atualizar botões do Direct: a cliente já vê um botão para cada produto, até quatro.",
                    "O Instagram só deixa responder até 24 horas depois da última mensagem da cliente.",
                    "Quer responder você mesmo por um tempo? Desmarque A IA responde sozinha."
                ]
            },
            {
                "n": 27,
                "youtubeId": "Ff28BYvEfyE",
                "menu": "Equipe",
                "title": "Equipe – Outra Pessoa Atende sem Você Passar a Sua Senha",
                "duration": "01:08",
                "summary": "Cada pessoa da equipe entra com o próprio acesso e só vê o chat, a agenda e os avisos.",
                "steps": [
                    "No menu, em Conta, clique em Equipe.",
                    "Quem você convidar não vê dinheiro, pedidos, produtos, campanhas nem configurações. São até três pessoas.",
                    "Escreva o nome de quem vai atender e clique em Criar convite.",
                    "Copie o link ou mande no WhatsApp. Ele vale por 7 dias, uma vez só.",
                    "Se o link vencer, clique em Link novo.",
                    "Para tirar o acesso, clique em Remover."
                ]
            },
            {
                "n": 28,
                "youtubeId": "ySgY3EE_XbU",
                "menu": "Etapas do CRM",
                "title": "Etapas do CRM – Monte o Funil do Jeito do Seu Negócio",
                "duration": "01:05",
                "summary": "Mude a ordem e o nome das etapas, esconda as que não usa e crie até dez etapas suas.",
                "steps": [
                    "No menu, clique em CRM e depois em Editar etapas.",
                    "Use as setas para mudar a ordem.",
                    "Clique no nome para trocar. A IA continua marcando os contatos do mesmo jeito.",
                    "Clique no olho para esconder uma etapa.",
                    "Em Nova etapa, crie até dez etapas suas. Nelas, é você quem coloca os contatos.",
                    "Clique em Salvar. Para desfazer tudo, use Voltar ao padrão."
                ]
            },
            {
                "n": 29,
                "youtubeId": "wNedHBwHtnQ",
                "menu": "Lembrete de Pix",
                "title": "Lembrete de Pix – Recupere a Venda de Quem Gerou e Não Pagou",
                "duration": "01:33",
                "summary": "Se o Pix ou boleto não for pago, o cliente recebe um lembrete sozinho pelo seu número oficial.",
                "steps": [
                    "No menu, clique em Pedidos e depois em Lembrete de Pix.",
                    "Escolha quanto tempo depois o lembrete sai (30 minutos é o recomendado), escreva o nome da empresa e salve.",
                    "Clique em Pedir aprovação à Meta.",
                    "Aprovada, clique em Testar no meu número.",
                    "Marque Ligar o lembrete e salve.",
                    "O envio é das 8h às 21h, uma vez por compra. Fora das 24 horas de conversa, a Meta cobra alguns centavos."
                ]
            },
            {
                "n": 30,
                "youtubeId": "r9kv0F4KXgc",
                "menu": "Avaliação no Google",
                "title": "Avaliação no Google – Peça Estrelas aos Seus Clientes no Automático",
                "duration": "01:29",
                "summary": "Depois que o pedido fica entregue ou pago, o cliente recebe o seu link de avaliação do Google.",
                "steps": [
                    "No menu, clique em Pedidos e depois em Avaliação no Google.",
                    "Regra do Google: só para quem atende o cliente pessoalmente, e nada de brinde ou desconto em troca.",
                    "Cole o link de avaliação do seu Perfil da Empresa, escolha quando pedir, escreva o nome da empresa e salve.",
                    "Clique em Pedir aprovação à Meta e, quando aprovar, faça um teste no seu número.",
                    "Marque Ligar o pedido de avaliação e salve.",
                    "Cada cliente recebe no máximo uma vez a cada 90 dias."
                ]
            },
            {
                "n": 31,
                "youtubeId": "LbBPbwbZGis",
                "menu": "Vender do meu jeito",
                "title": "Venda do Meu Jeito – A IA Vende como Você Trabalha: Correios, Pix ou Retirada",
                "duration": "01:14",
                "summary": "Para quem vende pelos Correios, recebe antes ou entrega do próprio jeito: a IA segue o que você escrever.",
                "steps": [
                    "No menu Atendente IA, em Como você vende, escolha Do meu jeito.",
                    "Nas instruções, clique em Colocar perguntas-guia.",
                    "Responda como você entrega, como o cliente paga, o que pedir para fechar e o que a IA nunca deve dizer.",
                    "Clique em Salvar configuração.",
                    "Só um produto é diferente? Na ficha dele, em Produtos, marque Do meu jeito.",
                    "O pedido aparece em Pedidos como Para enviar. Depois de mandar, marque como enviado."
                ]
            }
        ]
    }
]
