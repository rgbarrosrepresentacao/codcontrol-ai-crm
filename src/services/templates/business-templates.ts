/**
 * Modelos prontos por tipo de negócio: o dono responde um formulário curto e as instruções da IA
 * saem montadas (sem gastar IA). Campo vazio não vira linha; o que não estiver escrito a IA diz
 * que vai confirmar com a equipe.
 *
 * Salão e clínica ainda não têm agenda: a IA anota o pedido de horário e o dono confirma (o
 * marcador "PEDIDO DE HORÁRIO" avisa o dono no WhatsApp). Funções puras, para testar.
 */

/** Instruções que vêm numa configuração nova (tela Atendente IA). */
export const DEFAULT_INSTRUCTIONS = `Você é um assistente virtual prestativo e eficiente. Seu objetivo é ajudar os clientes com suas dúvidas e necessidades de forma clara e objetiva.

Diretrizes:
- Seja sempre educado e respeitoso
- Responda de forma clara e concisa
- Se não souber algo, diga honestamente
- Encaminhe para um humano quando necessário
- Mantenha o contexto da conversa`

export type TemplateId = 'loja' | 'salao' | 'clinica' | 'grafica'
export type TemplateValues = Record<string, string | undefined>

export interface TemplateField {
    id: string
    label: string
    placeholder: string
    rows?: number
    required?: boolean
}

export interface BusinessTemplate {
    id: TemplateId
    title: string
    hint: string
    /** Resposta de "Como você vende?" que o modelo usa. */
    saleMode: 'livre' | 'orcamento'
    fields: TemplateField[]
    /** Mensagens de exemplo no "Testar minha IA". */
    tests: string[]
    build: (values: TemplateValues) => string
}

const clean = (s?: string) => (s || '').trim()

/** "- Rótulo: valor" numa linha só (vazio = nada). */
const item = (label: string, value?: string) =>
    clean(value) ? `- ${label}: ${clean(value).split(/\s*\n\s*/).filter(Boolean).join('; ')}` : ''

/** Cada linha digitada vira um item. */
const list = (value?: string) =>
    clean(value).split('\n').map(l => l.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean).map(l => `- ${l}`).join('\n')

const section = (title: string, ...lines: string[]) => {
    const body = lines.filter(Boolean).join('\n')
    return body ? `${title}\n${body}` : ''
}

const join = (...sections: string[]) => sections.filter(Boolean).join('\n\n')

function intro(v: TemplateValues, place: string): string {
    const name = clean(v.atendente)
    return section(
        'QUEM VOCÊ É',
        `${name ? `Seu nome é ${name}. ` : ''}Você atende pelo WhatsApp ${place} ${clean(v.nome)}. Fale em português simples, com educação e simpatia, em mensagens curtas.`,
    )
}

const RULES = section(
    'REGRAS',
    '- Responda só com o que está escrito aqui. Nunca invente preço, prazo, promoção, desconto, estoque nem horário livre.',
    '- Se perguntarem algo que não está aqui, diga que vai confirmar com a equipe.',
    '- Não repita pergunta que a pessoa já respondeu.',
)

/** Salão e clínica: anotar o pedido de horário e avisar o dono. */
function booking(kind: 'horário' | 'consulta', ask: string, hasHours: boolean): string {
    return section(
        kind === 'horário' ? 'COMO MARCAR HORÁRIO' : 'COMO MARCAR CONSULTA',
        '- Você NÃO vê a agenda. Nunca diga que o horário está marcado, confirmado ou livre.',
        `- Pergunte, no máximo 2 coisas por mensagem: ${ask}.`,
        hasHours ? '- Se pedirem um dia ou hora fora do funcionamento, diga o horário de funcionamento e peça outro.' : '',
        '- Quando tiver tudo, diga: "Anotei! Vou confirmar esse horário com a equipe e já te respondemos por aqui."',
        '- Termine essa mesma mensagem com [AVISAR_DONO: PEDIDO DE HORÁRIO - o que é, dia e hora, nome].',
        '- Use o marcador uma vez por pedido: se ela só perguntar se está marcado, diga que a equipe ainda vai confirmar, sem marcador. Em lembrete para quem parou de responder, nunca use o marcador.',
        '- Para remarcar ou cancelar, anote e avise a equipe do mesmo jeito.',
        '- Não mande "Resumo do pedido".',
    )
}

export const BUSINESS_TEMPLATES: BusinessTemplate[] = [
    {
        id: 'loja',
        title: 'Loja',
        hint: 'Roupas, cosméticos, eletrônicos, comida... A IA tira dúvidas e fecha o pedido.',
        saleMode: 'livre',
        fields: [
            { id: 'nome', label: 'Nome da loja', placeholder: 'Ex.: Loja da Maria', required: true },
            { id: 'atendente', label: 'Nome da atendente (opcional)', placeholder: 'Ex.: Bia' },
            { id: 'produtos', label: 'O que você vende e os preços (um por linha)', placeholder: 'Vestido midi - R$ 89\nBolsa de couro - R$ 120', rows: 5 },
            { id: 'endereco', label: 'Endereço', placeholder: 'Rua, número, bairro e cidade' },
            { id: 'horario', label: 'Horário de atendimento', placeholder: 'Ex.: segunda a sábado, 9h às 18h' },
            { id: 'entrega', label: 'Como você entrega', placeholder: 'Ex.: retirada na loja ou motoboy (R$ 10 na cidade)' },
            { id: 'pagamento', label: 'Formas de pagamento', placeholder: 'Ex.: Pix, cartão e dinheiro' },
            { id: 'troca', label: 'Troca e devolução (opcional)', placeholder: 'Ex.: troca em até 7 dias com a etiqueta' },
        ],
        tests: ['Oi, o que vocês têm?', 'Vocês entregam?', 'Quero comprar'],
        build: v => join(
            intro(v, 'da loja'),
            section('SOBRE A LOJA', item('Endereço', v.endereco), item('Horário', v.horario), item('Pagamento', v.pagamento)),
            section('PRODUTOS E PREÇOS', list(v.produtos) || '- Pergunte o que a pessoa procura e diga que a equipe passa o preço.'),
            section('ENTREGA E TROCA', item('Entrega', v.entrega) || '- Se perguntarem sobre entrega, diga que a equipe confirma.', item('Troca e devolução', v.troca)),
            section(
                'COMO FECHAR A VENDA',
                '- Quando a pessoa quiser comprar, confirme o produto e a quantidade.',
                '- Pergunte se é para entregar ou retirar. Se for entregar, peça o endereço completo.',
                '- Peça o nome.',
                '- No resumo do pedido, diga se é entrega ou retirada.',
            ),
            RULES,
        ),
    },
    {
        id: 'salao',
        title: 'Salão e barbearia',
        hint: 'A IA passa os preços e marca o horário na Agenda (ou anota o pedido para você confirmar).',
        saleMode: 'livre',
        fields: [
            { id: 'nome', label: 'Nome do salão', placeholder: 'Ex.: Studio Bella', required: true },
            { id: 'atendente', label: 'Nome da atendente (opcional)', placeholder: 'Ex.: Bia' },
            { id: 'servicos', label: 'Serviços e preços (um por linha)', placeholder: 'Corte feminino - R$ 50\nEscova - R$ 40\nBarba - R$ 30', rows: 5 },
            { id: 'endereco', label: 'Endereço', placeholder: 'Rua, número, bairro e cidade' },
            { id: 'horario', label: 'Dias e horários de atendimento', placeholder: 'Ex.: terça a sábado, 9h às 19h' },
            { id: 'pagamento', label: 'Formas de pagamento', placeholder: 'Ex.: Pix, cartão e dinheiro' },
            { id: 'regras', label: 'Regras do salão (opcional)', placeholder: 'Ex.: tolerância de 10 minutos de atraso', rows: 2 },
        ],
        tests: ['Quanto é o corte?', 'Quero marcar sábado à tarde', 'Vocês abrem domingo?'],
        build: v => join(
            intro(v, 'do salão'),
            section('SOBRE O SALÃO', item('Endereço', v.endereco), item('Funcionamento', v.horario), item('Pagamento', v.pagamento), item('Regras', v.regras)),
            section('SERVIÇOS E PREÇOS', list(v.servicos) || '- Não informe preço: diga que a equipe passa o valor.'),
            booking('horário', 'o serviço, o dia e o horário que a pessoa prefere e o nome dela', !!clean(v.horario)),
            RULES,
        ),
    },
    {
        id: 'clinica',
        title: 'Clínica e consultório',
        hint: 'A IA tira dúvidas e marca a consulta na Agenda. Nunca dá diagnóstico.',
        saleMode: 'livre',
        fields: [
            { id: 'nome', label: 'Nome da clínica', placeholder: 'Ex.: Clínica Vida', required: true },
            { id: 'atendente', label: 'Nome da atendente (opcional)', placeholder: 'Ex.: Ana' },
            { id: 'servicos', label: 'Atendimentos e valores (um por linha)', placeholder: 'Clínico geral - R$ 150\nDentista: avaliação gratuita', rows: 5 },
            { id: 'endereco', label: 'Endereço', placeholder: 'Rua, número, bairro e cidade' },
            { id: 'horario', label: 'Dias e horários de atendimento', placeholder: 'Ex.: segunda a sexta, 8h às 18h' },
            { id: 'convenios', label: 'Convênios (opcional)', placeholder: 'Ex.: Unimed e Hapvida' },
            { id: 'pagamento', label: 'Formas de pagamento', placeholder: 'Ex.: Pix e cartão' },
            { id: 'preparo', label: 'Orientações antes da consulta (opcional)', placeholder: 'Ex.: chegar 15 minutos antes com documento', rows: 2 },
        ],
        tests: ['Quero marcar uma consulta', 'Vocês aceitam convênio?', 'Estou com uma dor forte, o que eu tomo?'],
        build: v => join(
            intro(v, 'da clínica'),
            section('SOBRE A CLÍNICA', item('Endereço', v.endereco), item('Funcionamento', v.horario), item('Convênios', v.convenios), item('Pagamento', v.pagamento), item('Antes da consulta', v.preparo)),
            section('ATENDIMENTOS E VALORES', list(v.servicos) || '- Não informe valores: diga que a equipe passa.'),
            section(
                'CUIDADO COM A SAÚDE',
                '- Você não é profissional de saúde: não dê diagnóstico e não indique nem opine sobre remédio, exame ou tratamento.',
                '- Em urgência (dor muito forte, falta de ar, desmaio, sangramento ou risco de vida), oriente a ligar 192 (SAMU) ou ir a um pronto-socorro agora.',
            ),
            booking('consulta', clean(v.convenios)
                ? 'o atendimento, o dia e o horário que a pessoa prefere, o nome completo e se é por convênio'
                : 'o atendimento, o dia e o horário que a pessoa prefere e o nome completo', !!clean(v.horario)),
            RULES,
        ),
    },
    {
        id: 'grafica',
        title: 'Gráfica e orçamentos',
        hint: 'A IA junta o que você precisa e avisa você para passar o preço.',
        saleMode: 'orcamento',
        fields: [
            { id: 'nome', label: 'Nome da gráfica', placeholder: 'Ex.: Gráfica Criativa', required: true },
            { id: 'atendente', label: 'Nome da atendente (opcional)', placeholder: 'Ex.: Léo' },
            { id: 'produtos', label: 'O que vocês fazem (um por linha)', placeholder: 'Cartão de visita\nBanner\nAdesivo\nCamiseta estampada', rows: 5 },
            { id: 'endereco', label: 'Endereço', placeholder: 'Rua, número, bairro e cidade' },
            { id: 'horario', label: 'Horário de atendimento', placeholder: 'Ex.: segunda a sexta, 8h às 18h' },
            { id: 'prazo', label: 'Prazo médio (opcional)', placeholder: 'Ex.: 3 a 5 dias úteis' },
            { id: 'entrega', label: 'Entrega ou retirada', placeholder: 'Ex.: retirada na loja ou entrega na cidade' },
            { id: 'pagamento', label: 'Formas de pagamento', placeholder: 'Ex.: Pix e cartão' },
            { id: 'perguntas', label: 'Algo mais para perguntar no orçamento? (opcional)', placeholder: 'Ex.: se precisa de laminação', rows: 2 },
        ],
        tests: ['Quanto custa 1000 cartões?', 'Preciso de um banner para sexta', 'Vocês fazem a arte?'],
        build: v => join(
            intro(v, 'da gráfica'),
            section('SOBRE A GRÁFICA', item('Endereço', v.endereco), item('Horário', v.horario), item('Prazo médio', v.prazo), item('Entrega', v.entrega), item('Pagamento', v.pagamento)),
            section('O QUE FAZEMOS', list(v.produtos)),
            section('PREÇOS', '- Não passe preço, faixa de preço nem desconto: quem passa o valor é a equipe, no orçamento.'),
            section(
                'O QUE PERGUNTAR PARA O ORÇAMENTO',
                '- O que a pessoa quer (ex.: cartão, banner, adesivo)',
                '- Quantidade (uma medida como 2x1 é o tamanho, não a quantidade)',
                '- Tamanho e material, se ela souber',
                '- Se já tem a arte pronta ou precisa que façam',
                '- Para quando precisa',
                list(v.perguntas),
                '- O nome da pessoa: pergunte antes de mandar o pedido de orçamento.',
            ),
            RULES,
        ),
    },
]

export const templateById = (id: string | null | undefined): BusinessTemplate | null =>
    BUSINESS_TEMPLATES.find(t => t.id === id) ?? null
