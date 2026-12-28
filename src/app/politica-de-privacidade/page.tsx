import { LegalLayout } from '@/components/LegalLayout'
import { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Política de Privacidade — CodControl AI CRM',
  description: 'Conheça nossa política de privacidade e como tratamos seus dados.',
}

export default function PoliticaDePrivacidade() {
  return (
    <LegalLayout 
      title="Política de Privacidade" 
      lastUpdated="27 de Dezembro de 2026"
    >
      <section>
        <p>
          A sua privacidade é importante para nós. Esta Política de Privacidade descreve como o <strong>CodControl AI CRM</strong> coleta, usa, processa e compartilha suas informações.
        </p>

        <h2>1. DADOS COLETADOS</h2>
        <p>Para o funcionamento da plataforma e prestação dos nossos serviços, podemos coletar os seguintes dados:</p>
        <ul>
          <li><strong>Identificação:</strong> Nome completo e empresa.</li>
          <li><strong>Contato:</strong> E-mail e número de telefone/WhatsApp.</li>
          <li><strong>Pagamento:</strong> Informações de faturamento necessárias para processar transações.</li>
          <li><strong>Operacionais:</strong> Dados técnicos e históricos de integrações com a API do WhatsApp para execução das automações.</li>
        </ul>

        <h2 id="instagram">1.1 INSTAGRAM (POSTAGENS E DIRECT)</h2>
        <p>
          Quando o usuário conecta a conta profissional do Instagram em <strong>Redes sociais</strong>, recebemos da Meta, com a autorização dele: o identificador e o nome de usuário da conta, a foto de perfil e um token de acesso. Usamos as permissões <em>instagram_business_basic</em> e <em>instagram_business_content_publish</em> somente para mostrar qual conta está conectada e publicar as fotos, carrosséis e Reels que o próprio usuário criou ou agendou no CRM.
        </p>
        <p>
          Se o usuário ligar a <strong>IA no Direct</strong> (no menu Direct do Instagram), usamos também a permissão <em>instagram_business_manage_messages</em> para receber as mensagens que os clientes dele enviam à conta e responder em nome dele, inclusive com inteligência artificial. Recebemos: o texto e os anexos da mensagem, o identificador, o nome e o nome de usuário de quem escreveu e, quando a conversa começou em um anúncio, o título e o código do anúncio. Essas conversas aparecem no CRM do usuário e são usadas apenas para o atendimento (responder, registrar pedidos e avisar o usuário). Para escrever as respostas, o conteúdo é processado pelo provedor de inteligência artificial (OpenAI).
        </p>
        <ul>
          <li>O token fica guardado criptografado e nunca é mostrado na tela nem compartilhado;</li>
          <li>Não lemos seguidores nem comentários, e só recebemos mensagens do Direct se o usuário ligar essa função;</li>
          <li>As fotos e vídeos enviados para posts ficam guardados apenas para serem publicados;</li>
          <li>O usuário pode desligar o Direct (botão <strong>Desligar</strong>) ou desconectar a conta (botão <strong>Desconectar</strong>) a qualquer momento: ao desconectar, o token é apagado na hora e os posts agendados são cancelados. As conversas já recebidas ficam no CRM até serem excluídas. Também é possível remover o acesso pelo próprio Instagram em Configurações → Apps e sites.</li>
        </ul>

        <h2>2. FINALIDADE</h2>
        <p>
          Os dados coletados são utilizados exclusivamente para:
        </p>
        <ul>
          <li>Prestação dos serviços contratados e execução de automações;</li>
          <li>Suporte técnico e atendimento ao cliente;</li>
          <li>Processamento de cobranças e faturamento;</li>
          <li>Garantia da segurança da plataforma e prevenção de fraudes;</li>
          <li>Cumprimento de obrigações legais e regulatórias.</li>
        </ul>

        <h2>3. COMPARTILHAMENTO</h2>
        <p>
          Seus dados poderão ser compartilhados com terceiros apenas quando estritamente necessário, incluindo:
        </p>
        <ul>
          <li><strong>Meta (WhatsApp e Instagram):</strong> Para a viabilização das integrações de chat e das postagens que o usuário pedir.</li>
          <li><strong>Gateways de Pagamento:</strong> Para o processamento seguro de assinaturas.</li>
          <li><strong>Parceiros Tecnológicos:</strong> Provedores de infraestrutura e serviços em nuvem essenciais para o sistema.</li>
        </ul>
        <p>
          <strong>Importante:</strong> Nunca vendemos seus dados pessoais para terceiros.
        </p>

        <h2>4. SEGURANÇA</h2>
        <p>
          Adotamos medidas técnicas e administrativas rigorosas para a proteção dos seus dados contra acessos indevidos, vazamentos, alterações ou destruição. Utilizamos criptografia e protocolos de segurança avançados.
        </p>

        <h2>5. DIREITOS DO TITULAR</h2>
        <p>
          Em conformidade com a <strong>LGPD</strong> (Lei Geral de Proteção de Dados), o usuário possui o direito de solicitar a qualquer momento:
        </p>
        <ul>
          <li>Acesso aos seus dados;</li>
          <li>Correção de dados incompletos ou inexatos;</li>
          <li>Exclusão de seus dados de nossa base;</li>
          <li>Informações sobre o compartilhamento de dados.</li>
        </ul>

        <h2 id="exclusao-de-dados">5.1 COMO PEDIR A EXCLUSÃO DOS DADOS</h2>
        <p>
          Para apagar os dados da sua conta, incluindo os dados recebidos do Instagram e da Meta, envie um e-mail para <strong>contato@codcontrolpro.bond</strong> com o assunto <strong>&quot;Exclusão de dados&quot;</strong> e o e-mail da sua conta no CodControl. Confirmamos o pedido e apagamos os dados em até 30 dias, guardando somente o que a lei obriga. Para cortar o acesso ao Instagram, basta clicar em <strong>Desconectar</strong> em Redes sociais: o acesso é removido na hora. Para apagar também as conversas recebidas pelo Direct, envie o pedido para o mesmo e-mail. Clientes que conversaram pelo Direct com uma loja também podem pedir a exclusão pela loja ou por esse e-mail.
        </p>

        <h2>6. RETENÇÃO</h2>
        <p>
          Os dados serão mantidos pelo período estritamente necessário para a execução contratual, suporte ao cliente e cumprimento de exigências legais. Após esse período, os dados serão excluídos ou anonimizados.
        </p>

        <div className="mt-12 pt-8 border-t border-white/5 space-y-4">
          <div>
            <h4 className="font-bold text-foreground">Contato para Privacidade:</h4>
            <p className="text-sm"><strong>E-mail:</strong> contato@codcontrolpro.bond</p>
            <p className="text-sm"><strong>WhatsApp:</strong> +55 98 98442-6359</p>
          </div>
          
          <div className="opacity-50 text-xs space-y-1">
            <p>R G Barros Representação</p>
            <p>CNPJ: 60.047.949/0001-79</p>
            <p>São Bernardo – MA</p>
          </div>
        </div>
      </section>
    </LegalLayout>
  )
}
