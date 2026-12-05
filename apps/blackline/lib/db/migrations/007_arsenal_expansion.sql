-- BlackWorld & BlackLine : expansion de l'arsenal (nouvelles armes et effets signatures).
INSERT INTO store_items(id,kind,target,name,credit_price) VALUES
 ('weapon-burst','weapon','burst','FA-X7 VORTEX',1250),
 ('weapon-pdw','weapon','pdw','PDW-57 KESTREL',950),
 ('weapon-revolver','weapon','revolver','MAG-44 CONDOR',900),
 ('weapon-launcher','weapon','launcher','MGL-40 PYRO',2200),
 ('shot-thermite','shot','thermite','THERMITE',400),
 ('kill-cryo','kill','cryo','FRACTURE CRYO',600)
ON CONFLICT (id) DO NOTHING;
