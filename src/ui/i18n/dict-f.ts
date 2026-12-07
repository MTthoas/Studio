// Traductions anglaises du Tableau de bord (features/dashboard.ts) et des graphiques ajoutés à ui/chart.ts.
// Clés = texte d'un nœud tel qu'écrit en français ; {0}, {1}… = morceaux variables.
export default {
  // Page
  'Tableau de bord': 'Dashboard',
  'Actualiser les données': 'Refresh data',
  'Ce que tes agents et tes modèles ont fait, d’après les données de cet appareil.': 'What your agents and models have done, based on this device’s data.',
  'Cette tuile n’a pas pu être affichée.': 'This tile couldn’t be displayed.',
  'Lecture des sessions…': 'Reading sessions…',

  // Exécutions (7 jours)
  'Exécutions': 'Runs',
  '7 derniers jours': 'Last 7 days',
  'exécution': 'run',
  'exécutions': 'runs',
  'session Claude Code': 'Claude Code session',
  'sessions Claude Code': 'Claude Code sessions',
  'automatisation': 'automation',
  'automatisations': 'automations',
  'Aucune exécution ces 7 derniers jours.': 'No runs in the last 7 days.',
  'Aucune automatisation ces 7 derniers jours. Les sessions Claude Code se lisent depuis l’app Mac.': 'No automations in the last 7 days. Claude Code sessions are read from the Mac app.',
  'Voir les automatisations': 'See automations',

  // Tokens du mois
  'Tokens du mois': 'Tokens this month',
  'tokens API': 'API tokens',
  'tokens via Claude Code': 'tokens via Claude Code',
  'via Claude Code (abonnement)': 'via Claude Code (subscription)',
  'Abonnement, hors budget API': 'Subscription, outside the API budget',
  'du budget de': 'of a budget of',
  'Pas de budget fixé': 'No budget set',
  'Fixer un budget': 'Set a budget',
  'Aucun appel à l’IA ce mois-ci.': 'No AI calls this month.',
  'Brancher un modèle': 'Connect a model',

  // Aujourd'hui
  'Aucune tâche ouverte.': 'No open tasks.',
  'Ouvrir les tâches': 'Open tasks',
  'tâche pour aujourd’hui': 'task for today',
  'tâches pour aujourd’hui': 'tasks for today',
  'tâche ouverte': 'open task',
  'tâches ouvertes': 'open tasks',
  '{0} en retard': '{0} overdue',

  // Exécutions par semaine
  'Exécutions par semaine': 'Runs per week',
  '{0} dernières semaines': 'Last {0} weeks',
  'cette semaine': 'this week',
  'Semaine du {0}': 'Week of {0}',
  'Autres projets': 'Other projects',
  'Exécutions par semaine sur {0} semaines : {1}': 'Runs per week over {0} weeks: {1}',
  'Les sessions Claude Code se lisent depuis l’app Mac, ou depuis un appareil lié au Mac.': 'Claude Code sessions are read from the Mac app, or from a device linked to the Mac.',
  'Les sessions Claude Code n’ont pas pu être lues.': 'Claude Code sessions couldn’t be read.',
  'Le serveur ne tient pas encore le compte des sessions par jour.': 'The server doesn’t count sessions per day yet.',
  'Aucune session ni automatisation ces 8 dernières semaines.': 'No sessions or automations in the last 8 weeks.',
  'Créer une automatisation': 'Create an automation',

  // Budget
  'Budget du mois': 'Monthly budget',
  'du budget': 'of budget',
  'Utilisés': 'Used',
  'Restants': 'Left',
  'Budget du mois : {0} tokens utilisés sur {1}, soit {2} %': 'Monthly budget: {0} tokens used out of {1}, that is {2} %',
  'Abonnement Claude Code': 'Claude Code subscription',
  'Abonnement Claude Code, {0} : {1} % utilisés': 'Claude Code subscription, {0}: {1} % used',
  'Fixer un budget API': 'Set an API budget',
  'Aucun budget mensuel fixé.': 'No monthly budget set.',

  // Fournisseurs et modèles
  'Tokens par fournisseur': 'Tokens by provider',
  'ce mois-ci': 'this month',
  'Tokens par fournisseur ce mois-ci : {0}': 'Tokens by provider this month: {0}',
  'Aucun token consommé ce mois-ci.': 'No tokens used this month.',
  'Voir l’utilisation': 'See usage',
  'Part des tokens': 'Token share',
  'par modèle': 'by model',
  'Autres modèles': 'Other models',
  'Part des tokens par modèle ce mois-ci : {0}': 'Token share by model this month: {0}',
  'La répartition par modèle apparaîtra après le premier appel.': 'The breakdown by model will appear after the first call.',
  'Ouvrir les réglages IA': 'Open AI settings',
} as Record<string, string>;
