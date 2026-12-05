-- BlackWorld 3.0 : ajout des voitures et motos personnelles au catalogue de la boutique.
INSERT INTO store_items(id,kind,target,name,credit_price) VALUES
 ('vehicle-sentinel-gt','vehicle','sentinel_gt','BERLINE SENTINEL GT',650),
 ('vehicle-apex-coupe','vehicle','apex_coupe','COUPÉ APEX RS',1100),
 ('vehicle-nomad-suv','vehicle','nomad_suv','SUV NOMAD 4×4',950),
 ('vehicle-solaris-x','vehicle','solaris_x','SUPERCAR SOLARIS X',2100),
 ('vehicle-moto-hornet','vehicle','moto_hornet','MOTO HORNET 750',500),
 ('vehicle-moto-viper','vehicle','moto_viper','MOTO VIPER-R 1000',1450),
 ('vehicle-moto-lynx','vehicle','moto_lynx','MOTO LYNX TRAIL',750)
ON CONFLICT (id) DO NOTHING;
