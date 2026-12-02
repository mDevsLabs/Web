-- BlackWorld 2.0 : ajout des skins d'armes et tenues d'opérateur achetables en BW.
INSERT INTO store_items(id,kind,target,name,credit_price) VALUES
 ('skin-carbon','skin','carbon','CARBONE TACTIQUE',350),
 ('skin-sylva','skin','sylva','CANOPÉE SYLVA',400),
 ('skin-port','skin','port','ABYSSE PORT-AIGUE',400),
 ('skin-cryo','skin','cryo','GIVRE GIVREMUR',450),
 ('skin-owl-gold','skin','owl_gold','OR OWL',500),
 ('skin-braise','skin','braise','MAGMA BRAISE',500),
 ('skin-cyber','skin','cyber','NÉON APEX',600),
 ('skin-obsidian','skin','obsidian','OBSIDIENNE ROYALE',750),
 ('outfit-sylva','outfit','sylva','ÉCLAIREUR SYLVA',500),
 ('outfit-port','outfit','port','CORSAIRE AIGUE',500),
 ('outfit-cryo','outfit','cryo','CRYO-VANGUARD',550),
 ('outfit-braise','outfit','braise','IGNIS FORGE',600),
 ('outfit-owl','outfit','owl','SENTINELLE OWL',650),
 ('outfit-cyber','outfit','cyber','OPÉRATEUR APEX',700)
ON CONFLICT (id) DO NOTHING;
