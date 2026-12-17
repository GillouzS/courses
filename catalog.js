// Catalogue intégré : produits courants classés par rayon (identifiants des rayons par défaut).
const CATALOG_RAW = {
  fl: "Pommes|Poires|Bananes|Oranges|Clémentines|Citrons|Citrons verts|Pamplemousses|Kiwis|Raisin|Fraises|Framboises|Myrtilles|Cerises|Abricots|Pêches|Nectarines|Prunes|Melon|Pastèque|Ananas|Mangue|Avocats|Tomates|Tomates cerises|Concombre|Courgettes|Aubergines|Poivrons|Carottes|Pommes de terre|Patates douces|Oignons|Oignons rouges|Échalotes|Ail|Poireaux|Céleri|Brocolis|Chou-fleur|Chou|Épinards|Salade|Laitue|Mâche|Roquette|Endives|Champignons|Haricots verts|Petits pois|Radis|Betteraves|Navets|Potiron|Butternut|Fenouil|Asperges|Artichauts|Persil|Coriandre|Basilic|Ciboulette|Menthe|Thym|Gingembre",
  boul: "Pain|Baguette|Pain de mie|Pain complet|Pain de campagne|Croissants|Pains au chocolat|Brioche|Biscottes|Pains burger|Tortillas",
  bouch: "Steak haché|Bœuf|Rôti de bœuf|Entrecôte|Bœuf bourguignon|Poulet|Blancs de poulet|Cuisses de poulet|Dinde|Escalopes de dinde|Porc|Côtes de porc|Rôti de porc|Agneau|Gigot|Veau|Saucisses|Merguez|Chipolatas|Viande hachée",
  pois: "Saumon|Cabillaud|Colin|Thon frais|Crevettes|Moules|Huîtres|Dorade|Bar|Sole|Truite|Saumon fumé|Surimi|Noix de Saint-Jacques",
  frais: "Jambon|Jambon cru|Lardons|Bacon|Saucisson|Chorizo|Rillettes|Pâté|Blanc de poulet tranché|Knacki|Pâte feuilletée|Pâte brisée|Pâte à pizza|Pâtes fraîches|Gnocchis|Raviolis|Houmous|Taboulé|Quiche|Pizza|Tofu",
  prep: "Plats préparés|Lasagnes|Hachis parmentier|Gratin dauphinois|Salade composée|Sandwich|Wraps|Sushis|Soupe fraîche|Couscous|Paella|Poulet rôti|Taboulé oriental|Nems",
  lait: "Lait|Lait demi-écrémé|Lait d'amande|Lait de soja|Beurre|Beurre doux|Beurre demi-sel|Crème fraîche|Crème liquide|Yaourts|Yaourts nature|Yaourts aux fruits|Fromage blanc|Petits-suisses|Skyr|Œufs|Emmental râpé|Comté|Camembert|Brie|Mozzarella|Parmesan|Chèvre|Roquefort|Feta|Fromage à raclette|Gruyère|Crème dessert|Riz au lait|Mascarpone|Ricotta",
  surg: "Frites surgelées|Légumes surgelés|Épinards surgelés|Petits pois surgelés|Pizza surgelée|Glaces|Sorbet|Poisson pané|Steaks hachés surgelés|Fruits rouges surgelés|Crevettes surgelées|Haricots verts surgelés|Poêlée de légumes|Glaçons",
  epsal: "Pâtes|Spaghetti|Riz|Riz basmati|Semoule|Quinoa|Lentilles|Pois chiches|Haricots rouges|Farine|Huile d'olive|Huile de tournesol|Vinaigre|Vinaigre balsamique|Moutarde|Mayonnaise|Ketchup|Sauce soja|Sauce tomate|Coulis de tomate|Concentré de tomate|Sel|Poivre|Épices|Curry|Paprika|Herbes de Provence|Bouillon cube|Thon en boîte|Sardines|Maïs|Cornichons|Olives|Chips|Cacahuètes|Crackers|Soupe|Purée en flocons|Chapelure|Levure boulangère",
  epsuc: "Sucre|Sucre en poudre|Cassonade|Miel|Confiture|Pâte à tartiner|Céréales|Muesli|Flocons d'avoine|Biscuits|Gâteaux|Madeleines|Chocolat|Chocolat noir|Chocolat à pâtisser|Bonbons|Compote|Fruits secs|Amandes|Noix|Raisins secs|Levure chimique|Sucre vanillé|Café|Café moulu|Capsules de café|Thé|Tisane|Chocolat en poudre|Lait concentré|Crêpes",
  boiss: "Eau|Eau minérale|Eau gazeuse|Jus d'orange|Jus de pomme|Jus de fruits|Soda|Cola|Limonade|Sirop|Thé glacé",
  cave: "Vin rouge|Vin blanc|Vin rosé|Champagne|Bière|Cidre|Apéritif|Whisky|Rhum",
  hyg: "Papier toilette|Mouchoirs|Gel douche|Savon|Shampooing|Après-shampooing|Dentifrice|Brosse à dents|Déodorant|Rasoirs|Mousse à raser|Coton|Cotons-tiges|Crème hydratante|Serviettes hygiéniques|Tampons|Fil dentaire|Bain de bouche|Crème solaire|Pansements",
  entr: "Liquide vaisselle|Pastilles lave-vaisselle|Lessive|Adoucissant|Éponges|Essuie-tout|Sacs poubelle|Nettoyant multi-usage|Javel|Vinaigre blanc|Nettoyant WC|Nettoyant vitres|Film alimentaire|Papier aluminium|Papier cuisson|Sacs congélation|Liquide de rinçage|Sel lave-vaisselle|Lingettes ménagères|Désodorisant",
  bebe: "Couches|Lingettes bébé|Lait infantile|Petits pots|Compotes bébé",
  anim: "Croquettes chat|Croquettes chien|Pâtée chat|Pâtée chien|Litière|Friandises animaux",
  maison: "Piles|Ampoules|Bougies|Allumettes|Ruban adhésif|Stylos|Charbon de bois"
};
const CATALOG = Object.entries(CATALOG_RAW).flatMap(([aisle, s]) => s.split('|').map(name => ({ name, aisle })));
