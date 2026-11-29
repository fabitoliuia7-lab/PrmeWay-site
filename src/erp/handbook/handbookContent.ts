export interface HandbookStep {
  title: string;
  detail: string;
}

export interface HandbookChapter {
  id: string;
  number: string;
  title: string;
  subtitle: string;
  readTime: string;
  objective: string;
  targetRoute?: string;
  targetLabel?: string;
  specialTool?: 'DEBIT_NOTE' | 'SOURCING';
  steps: HandbookStep[];
  practicalExample: {
    scenario: string;
    flow: string[];
  };
  tips: string[];
}

export const HANDBOOK_CHAPTERS: HandbookChapter[] = [
  {
    id: 'cap-1',
    number: '01',
    title: 'Visão Geral do Ecossistema PrimeWay ERP',
    subtitle: 'Como o CRM, Importações, Sourcing, Nota de Débito e Contabilidade funcionam num único sistema',
    readTime: '3 min',
    objective:
      'Compreender a arquitectura unificada da PrimeWay Invest & Logística (NUIT 400892104), a navegação lateral e o fluxo completo entre operação comercial e registo financeiro.',
    targetRoute: '/',
    targetLabel: 'Abrir Dashboard Executivo',
    steps: [
      {
        title: 'Menu Lateral Fixo (Esquerda)',
        detail:
          'Agrupa todas as áreas em três blocos: Comercial & Operações (Dashboard, CRM, Oportunidades, Agenda, Importações, Relatórios CRM), Contabilidade & Tesouraria (Painel Financeiro, AP/AR, Reconciliação, Razão & Diário, DRE & Auditoria) e Formação (este Mini-eBook).',
      },
      {
        title: 'Barra Superior de Trabalho',
        detail:
          'Mostra o módulo actual, a identificação fiscal da PrimeWay (MZN · NUIT 400892104) e atalhos rápidos para emitir uma Nota de Débito ou entrar no módulo de Sourcing.',
      },
      {
        title: 'Base de Dados Única (Cloud Firestore)',
        detail:
          'Todos os clientes, cotações, importações, facturas e lançamentos contabilísticos partilham a mesma base de dados em nuvem. Ao criar uma factura AR, pode seleccionar directamente clientes registados no CRM.',
      },
      {
        title: 'Regresso ao Portal Público',
        detail:
          'Use o botão "Voltar ao Site" na base do menu lateral sempre que precisar de aceder à calculadora pública de fretes, rastreio público ou página institucional.',
      },
    ],
    practicalExample: {
      scenario: 'Ciclo Completo de uma Importação na PrimeWay',
      flow: [
        '1. Registar o cliente em CRM (Clientes) e abrir a negociação em Oportunidades.',
        '2. Pesquisar fornecedor/preço em Sourcing ou simular custos e gerar Nota de Débito.',
        '3. Acompanhar o embarque em Importações (China/África do Sul -> Maputo).',
        '4. Emitir Factura AR em Contas a Pagar / Receber ligada ao cliente CRM.',
        '5. Confirmar entrada na conta Nedbank Moçambique (ou outra conta adicionada) em Reconciliação Bancária e fechar o mês na DRE.',
      ],
    },
    tips: [
      'Apenas contas de Administração autenticadas sincronizam alterações permanentes no ERP.',
      'Todos os valores monetários do razão utilizam precisão fixa em MZN (Metical) para evitar erros de arredondamento.',
    ],
  },
  {
    id: 'cap-2',
    number: '02',
    title: 'CRM (Clientes) & Pipeline de Oportunidades',
    subtitle: 'Cadastro rigoroso de clientes, contactos e controlo do funil comercial em MZN',
    readTime: '4 min',
    objective:
      'Aprender a criar fichas de clientes completas, registar oportunidades comerciais por estágio e converter negócios ganhos em receita real.',
    targetRoute: '/clients',
    targetLabel: 'Ir para CRM (Clientes)',
    steps: [
      {
        title: 'Registar um Novo Cliente',
        detail:
          'Aceda a "CRM (Clientes)" e clique em "Novo Cliente". Preencha o nome/empresa, telefone WhatsApp, e-mail, NUIT e notas de preferência (ex.: cargas marítimas LCL da China).',
      },
      {
        title: 'Consultar Histórico na Ficha do Cliente',
        detail:
          'Clique sobre qualquer cliente na lista para abrir os seus detalhes, verificar oportunidades associadas, histórico de importações e tarefas agendadas.',
      },
      {
        title: 'Gerir o Funil em Oportunidades',
        detail:
          'Em "Oportunidades", crie cada nova cotação ou proposta com o valor estimado em MZN e o estágio actual (ex.: Qualificação, Proposta Enviada, Negociação, Ganho, Perdido).',
      },
      {
        title: 'Monitorizar o Valor em Pipeline',
        detail:
          'O Dashboard Executivo soma automaticamente o valor total das oportunidades e exibe gráficos por estágio para apoiar reuniões comerciais semanais.',
      },
    ],
    practicalExample: {
      scenario: 'Cliente Empresarial solicita importação de máquinas de Guangzhou',
      flow: [
        '1. Abrir CRM -> Criar ficha "Construtora Maputo Lda" com NUIT e contacto do director.',
        '2. Abrir Oportunidades -> Criar negócio "Importação Máquina Industrial (12 CBM)" no valor de MZN 420.000,00 no estágio "Proposta Enviada".',
        '3. Após aprovação do cliente, actualizar o estágio para "Ganho" e avançar para Importações & Facturação.',
      ],
    },
    tips: [
      'Mantenha o nome do cliente consistente no CRM: ele aparece automaticamente nas sugestões ao emitir Facturas AR.',
      'Nunca deixe oportunidades antigas paradas sem actualizar o estágio ou agendar um follow-up.',
    ],
  },
  {
    id: 'cap-3',
    number: '03',
    title: 'Agenda, Follow-ups & Gestão de Importações',
    subtitle: 'Controlo rigoroso de prazos de contacto e rastreio de cargas China / África do Sul',
    readTime: '4 min',
    objective:
      'Garantir que nenhuma cotação fica sem acompanhamento e manter o estado logístico das encomendas sempre actualizado.',
    targetRoute: '/agenda',
    targetLabel: 'Abrir Agenda & Follow-up',
    steps: [
      {
        title: 'Criar Tarefas na Agenda & Follow-up',
        detail:
          'Registe lembretes de chamada, envio de factura ou cobrança com data/hora e prioridade (Alta, Média, Baixa). O contador vermelho no menu lateral indica tarefas pendentes até hoje.',
      },
      {
        title: 'Concluir ou Reagendar Follow-ups',
        detail:
          'Assim que contactar o cliente, marque a tarefa como concluída para manter a equipa alinhada e o painel de alertas limpo.',
      },
      {
        title: 'Registar e Actualizar Importações',
        detail:
          'No módulo "Importações", crie o processo logístico associando origem (China ou África do Sul), via (Marítimo CBM ou Aéreo KG), cliente e estado actual (ex.: Em Trânsito, Chegada Maputo, Entregue).',
      },
      {
        title: 'Consultar Detalhes da Importação',
        detail:
          'Abra cada importação para registar notas operacionais, pesos/volumes taxáveis e confirmar se já foi facturada ou liquidada.',
      },
    ],
    practicalExample: {
      scenario: 'Acompanhamento de carga marítima LCL em trânsito para o Porto de Maputo',
      flow: [
        '1. Criar processo em Importações com código PW-4646 e estado "Em Trânsito".',
        '2. Criar tarefa em Agenda para 3 dias antes da chegada prevista: "Preparar Nota de Débito e avisar cliente".',
        '3. À chegada da carga, alterar estado em Importações e gerar a Nota de Débito oficial.',
      ],
    },
    tips: [
      'Priorize diariamente todas as tarefas sinalizadas com o indicador numérico em "Agenda & Follow-up".',
      'Use descrições claras nas tarefas (ex.: "Cobrar 50% adiantamento frete PW-4646") para qualquer colega poder assumir o atendimento.',
    ],
  },
  {
    id: 'cap-4',
    number: '04',
    title: 'Sourcing & Emissão de Nota de Débito',
    subtitle: 'Pesquisa de fornecedores, comparação de cotações e emissão de facturas de chegada em PDF',
    readTime: '4 min',
    objective:
      'Dominar os dois atalhos operacionais da barra superior do ERP: Sourcing na origem e emissão rápida de Nota de Débito para clientes.',
    specialTool: 'DEBIT_NOTE',
    targetLabel: 'Abrir Nota de Débito',
    steps: [
      {
        title: 'Módulo de Sourcing (Barra Superior)',
        detail:
          'Clique em "Sourcing" para gerir fornecedores, catálogo de produtos, cotações comparativas e documentos de origem. Tudo sincroniza com o Firestore quando está em conta Admin.',
      },
      {
        title: 'Abrir a Nota de Débito',
        detail:
          'Clique em "Nota de Débito" na barra superior do ERP (ou no menu principal) para abrir o formulário de Factura de Chegada de Carga.',
      },
      {
        title: 'Preencher Dados da Carga e Faturação',
        detail:
          'Indique Cliente, Operador, Código de Rastreio (ex.: PW-4646), Origem (China / África do Sul), Via (Aéreo KG / Marítimo CBM), modalidade (Apenas Frete, Apenas Taxas ou Frete e Taxas) e Tipo de Faturação (Normal, Parcial ou Adiantamento).',
      },
      {
        title: 'Adicionar Itens, Salvar e Exportar PDF',
        detail:
          'Insira Order Number, Descrição, Qtd (PKGS), Actual/Chargeable CBM e Preço Unitário em MZN. Clique em "Salvar" para arquivar e "Exportar Debit Note PDF" para enviar ao cliente.',
      },
    ],
    practicalExample: {
      scenario: 'Cobrança de frete e taxas aduaneiras de chegada',
      flow: [
        '1. Clicar em "Nota de Débito" no topo do ERP.',
        '2. Seleccionar Origem: China · Marítimo (CBM) · Frete e Taxas.',
        '3. Lançar 1 item de 2.40 CBM a MZN 21.450,00/CBM = MZN 51.480,00.',
        '4. Salvar e exportar o PDF oficial com o logótipo PrimeWay para envio via WhatsApp ou e-mail.',
      ],
    },
    tips: [
      'Depois de emitir a Nota de Débito ao cliente, registe a mesma obrigação em Contas a Receber (AR) para controlar a cobrança no balancete e fluxo de caixa.',
      'Verifique sempre se seleccionou "Chargeable" correcto antes de exportar o PDF final.',
    ],
  },
  {
    id: 'cap-5',
    number: '05',
    title: 'Painel Financeiro & Contas a Pagar / Receber',
    subtitle: 'Registo rápido de caixa, facturação AP/AR, descontos, juros de mora e liquidação bancária',
    readTime: '5 min',
    objective:
      'Operar o ciclo financeiro diário da PrimeWay: receitas e despesas imediatas, emissão de facturas a clientes (AR) e fornecedores (AP), e liquidação com cálculo automático de descontos ou juros.',
    targetRoute: '/finance',
    targetLabel: 'Abrir Painel Financeiro',
    steps: [
      {
        title: 'Registo Rápido no Painel Financeiro',
        detail:
          'Use "Receita Caixa" ou "Despesa Caixa" para movimentos imediatos na conta principal Nedbank Moçambique (1010) ou em qualquer outra conta bancária que adicionar (BCI, Millennium bim, Standard Bank, Absa, Moza Banco, etc.), ou "Factura Cliente" / "Factura Fornecedor" para criar títulos a prazo.',
      },
      {
        title: 'Configurar & Adicionar Bancos de Moçambique',
        detail:
          'No bloco "Contas Bancárias", clique em "Editar NIB/Conta" para colocar o número e NIB/IBAN real do Nedbank Moçambique, ou clique em "Adicionar Banco" para registar outras contas corporativas (MZN, USD, ZAR ou EUR) — cada nova conta cria automaticamente a sua subconta PGC.',
      },
      {
        title: 'Emitir Factura Ligada ao CRM (Contas a Pagar / Receber)',
        detail:
          'Em "Contas a Pagar / Receber", escolha AR (Clientes) ou AP (Fornecedores), clique em "Nova Factura", seleccione o cliente do CRM, Centro de Custo (ex.: CC-PW-100 Logística) e Conta PGC (4010 Receitas ou 5100 Custos).',
      },
      {
        title: 'Calcular Descontos ou Juros na Liquidação',
        detail:
          'Clique numa factura da tabela para abrir a "Liquidação de Factura". Ao escolher a data de pagamento, o motor calcula automaticamente 2% de desconto de pronto pagamento (se liquidado até à data limite) ou multa + juros diários (se vencido).',
      },
      {
        title: 'Confirmar Liquidação e Emitir PDF Fiscal',
        detail:
          'Escolha a conta bancária de destino (Nedbank Moçambique ou outro banco configurado) e confirme. Pode descarregar o PDF oficial da factura ou comprovativo em qualquer momento.',
      },
    ],
    practicalExample: {
      scenario: 'Recebimento de cliente com atraso de 10 dias',
      flow: [
        '1. Emitir Factura AR de MZN 100.000,00 com vencimento a 15 dias.',
        '2. Cliente paga 10 dias após o vencimento -> seleccionar a factura e indicar a data real de pagamento.',
        '3. O calculador aplica a multa e juros proporcionais automaticamente e lança Banco (Débito) vs Clientes 1200 + Juros 4060 (Crédito).',
      ],
    },
    tips: [
      'Associe sempre o Centro de Custo correcto (CC-PW-100 Logística, CC-PW-200 Aduaneiro, CC-PW-300 Administração) para saber a rentabilidade real de cada área.',
      'Para eliminar uma factura lançada por engano, clique em "Eliminar" e depois em "Confirmar" — a eliminação remove também o lançamento contabilístico associado.',
    ],
  },
  {
    id: 'cap-6',
    number: '06',
    title: 'Reconciliação Bancária & Razão Geral (PGC-NIRF)',
    subtitle: 'Cruzamento automático OFX/CSV (±4 dias), lançamentos manuais e estornos seguros',
    readTime: '5 min',
    objective:
      'Manter os saldos do Nedbank Moçambique e restantes contas bancárias da empresa 100% conciliados com a contabilidade e dominar lançamentos compostos em Partida Dobrada.',
    targetRoute: '/finance/reconciliation',
    targetLabel: 'Abrir Reconciliação Bancária',
    steps: [
      {
        title: 'Importar Extracto Bancário (OFX ou CSV)',
        detail:
          'Em "Reconciliação Bancária", seleccione a conta bancária (Nedbank Moçambique ou outro banco adicionado), clique em "Importar Extracto OFX / CSV" e carregue o ficheiro do banco ou cole as linhas CSV.',
      },
      {
        title: 'Confirmar Correspondências Automáticas (±4 dias)',
        detail:
          'O algoritmo compara cada movimento bancário com as linhas pendentes do Diário Geral pela igualdade exacta do valor, janela de ±4 dias e referência documental, atribuindo uma percentagem de confiança. Clique em "Confirmar Match".',
      },
      {
        title: 'Criar Lançamento Composto no Razão & Diário (GL)',
        detail:
          'Em "Razão & Diário (GL)", clique em "Novo Lançamento GL". Adicione 2 ou mais linhas garantindo que Total Débito = Total Crédito. Pode lançar em USD/ZAR convertendo pela taxa de câmbio para MZN.',
      },
      {
        title: 'Adicionar Contas PGC ou Executar Estornos',
        detail:
          'Se precisar de uma subconta nova, use "Nova Conta PGC". Para corrigir um lançamento já publicado sem quebrar a auditoria, clique em "Estornar" e indique o motivo — o sistema gera um lançamento inverso automático.',
      },
    ],
    practicalExample: {
      scenario: 'Transferência de cliente USD convertida para MZN e conciliada',
      flow: [
        '1. Em Razão & Diário, lançar movimento em USD com taxa de câmbio 63.90 (Débito 1010 Nedbank Moçambique / Crédito 4010 Receitas).',
        '2. Importar linha do extracto bancário do Nedbank Moçambique em MZN.',
        '3. O sistema sugere correspondência de 95–100% -> clicar em "Confirmar Match" para marcar a linha como Reconciliada.',
      ],
    },
    tips: [
      'Em contabilidade oficial, prefira sempre "Estornar" em vez de "Eliminar" quando o documento já tiver sido reportado ou conferido.',
      'Consulte o "Balancete de Verificação" no topo de Razão & Diário para confirmar que Total Débitos == Total Créditos.',
    ],
  },
  {
    id: 'cap-7',
    number: '07',
    title: 'DRE, Balancete, Fecho de Período & Auditoria',
    subtitle: 'Demonstrações financeiras oficiais (Decreto 70/2009), previsão a 90 dias e fecho mensal',
    readTime: '4 min',
    objective:
      'Extrair relatórios oficiais da PrimeWay com NUIT 400892104, analisar resultados em Acréscimo ou Caixa, encerrar períodos mensais e verificar a integridade SHA-256.',
    targetRoute: '/finance/reports',
    targetLabel: 'Abrir DRE & Auditoria',
    steps: [
      {
        title: 'Analisar a DRE (Acréscimo vs. Caixa)',
        detail:
          'Em "DRE, Balancete & Auditoria", alterne entre "Acréscimo" (facturação emitida/incorrida segundo o PGC-NIRF) e "Caixa" (dinheiro efectivamente recebido e pago).',
      },
      {
        title: 'Consultar Fluxo de Caixa e Previsão a 90 Dias',
        detail:
          'Verifique as entradas/saídas operacionais, o saldo final em Caixa & Bancos e a Posição Projectada a 90 dias (Caixa Actual + AR em Aberto - AP em Aberto).',
      },
      {
        title: 'Exportar PDF e CSV Oficiais (PGC-NIRF)',
        detail:
          'Use os botões "DRE PDF", "DRE CSV", "Balancete PDF" e "Balancete CSV" na barra superior para gerar documentos prontos para a contabilidade certificada (OCAM) e Autoridade Tributária.',
      },
      {
        title: 'Fechar Períodos Mensais & Verificar Auditoria',
        detail:
          'Após conferir o mês, clique em "Fechar Período" (ex.: 2026-11). Nenhum lançamento retroactivo poderá ser inserido nesse mês salvo reabertura explícita. Todas as acções ficam gravadas com código SHA-256 no registo de auditoria.',
      },
    ],
    practicalExample: {
      scenario: 'Rotina de Fecho Mensal da PrimeWay Invest & Logística',
      flow: [
        '1. Confirmar que todas as facturas do mês e extractos do Nedbank Moçambique (e demais contas) estão lançados e conciliados.',
        '2. Descarregar o Balancete PDF e a DRE PDF (Acréscimo) para arquivo mensal.',
        '3. Clicar em "Fechar Período" para selar o mês contra edições acidentais.',
      ],
    },
    tips: [
      'Apenas utilize "Reiniciar Movimentos" na zona de auditoria se estiver em fase de testes e pretender limpar todos os lançamentos financeiros da empresa.',
      'Guarde uma cópia em PDF da DRE e do Balancete sempre antes de encerrar o período contabilístico.',
    ],
  },
];

export const OPERATOR_CHECKLIST: Array<{
  frequency: 'Diário' | 'Semanal' | 'Mensal';
  task: string;
}> = [
  { frequency: 'Diário', task: 'Verificar alertas pendentes em Agenda & Follow-up e contactar clientes prioritários.' },
  { frequency: 'Diário', task: 'Actualizar o estado das cargas em Importações e emitir Notas de Débito de chegadas.' },
  { frequency: 'Diário', task: 'Lançar receitas e despesas de caixa no Painel Financeiro com o Centro de Custo correcto.' },
  { frequency: 'Semanal', task: 'Rever o funil em Oportunidades e converter negociações ganhas em facturação AR.' },
  { frequency: 'Semanal', task: 'Importar extractos OFX/CSV do Nedbank Moçambique (e outras contas activas) e confirmar correspondências.' },
  { frequency: 'Semanal', task: 'Acompanhar facturas AR vencidas em Contas a Pagar / Receber para cobrança activa.' },
  { frequency: 'Mensal', task: 'Conferir o Balancete de Verificação (Débitos = Créditos) e a DRE (Acréscimo vs. Caixa).' },
  { frequency: 'Mensal', task: 'Exportar DRE PDF e Balancete PDF oficiais (NUIT 400892104) e fechar o período contabilístico.' },
];
