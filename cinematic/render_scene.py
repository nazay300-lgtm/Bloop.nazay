"""Bloop cinematic environment. Blender 4.x, CPU Cycles, no external textures.
blender -b -t 4 -P cinematic/render_scene.py -- --scene chat --out cinematic/output --frames 1
"""
import bpy, math, os, sys, argparse, random
from mathutils import Vector, noise
from math import sin, cos, pi
args=argparse.ArgumentParser()
args.add_argument('--scene',choices=['chat','call'],default='chat')
args.add_argument('--out',default='cinematic/output')
args.add_argument('--frames',type=int,default=1)
args.add_argument('--width',type=int,default=960)
args.add_argument('--samples',type=int,default=24)
args.add_argument('--start',type=int,default=0)
args.add_argument('--end',type=int,default=None)
a=args.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
if a.frames<1 or not 0<=a.start<(a.end if a.end is not None else a.frames)<=a.frames:
    args.error('invalid animation frame range')
os.makedirs(a.out,exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
s=bpy.context.scene
s.render.engine='CYCLES'
s.cycles.device='CPU'
s.cycles.samples=a.samples
s.cycles.use_denoising=True
# Distro Blender may be built without OpenImageDenoise; use a higher-sample fallback.
s.cycles.max_bounces=8
s.cycles.transmission_bounces=4
s.cycles.volume_bounces=2
s.cycles.adaptive_threshold=.035
s.view_settings.exposure=.35
s.render.resolution_x=a.width
s.render.resolution_y=round(a.width*9/16)
s.render.resolution_percentage=100
s.render.image_settings.file_format='PNG'
s.render.image_settings.color_mode='RGB'
s.render.fps=24
s.view_settings.view_transform='AgX'
s.world=bpy.data.worlds.new('Deep ocean')
s.world.use_nodes=True
bg=s.world.node_tree.nodes.get('Background')
bg.inputs['Color'].default_value=(.025,.12,.18,1)
bg.inputs['Strength'].default_value=.35
def aim(obj,target):
    obj.rotation_euler=(Vector(target)-obj.location).to_track_quat('-Z','Y').to_euler()
def mat(name):
    m=bpy.data.materials.new(name);m.use_nodes=True
    n=m.node_tree.nodes;n.clear()
    return m,n,m.node_tree.links
def socket(node,name,value):
    if name in node.inputs:node.inputs[name].default_value=value
def ramp(n,links,source,stops):
    r=n.new('ShaderNodeValToRGB')
    el=r.color_ramp.elements
    el[0].position,el[0].color=stops[0]
    el[1].position,el[1].color=stops[-1]
    for p,c in stops[1:-1]:el.new(p).color=c
    links.new(source,r.inputs[0])
    return r.outputs[0]
def tex(n,l,coord,scale,detail=3):
    x=n.new('ShaderNodeTexNoise');socket(x,'Scale',scale);socket(x,'Detail',detail);socket(x,'Roughness',.72);l.new(coord,x.inputs['Vector']);return x
def ice_material():
    m,n,l=mat('Glacial blue ice | layered fractures')
    out=n.new('ShaderNodeOutputMaterial')
    bs=n.new('ShaderNodeBsdfPrincipled')
    socket(bs,'IOR',1.31);socket(bs,'Transmission Weight',.36)
    socket(bs,'Coat Weight',.21);socket(bs,'Coat Roughness',.14)
    coord=n.new('ShaderNodeTexCoord').outputs['Object']
    broad=tex(n,l,coord,.92,3)
    col=ramp(n,l,broad.outputs['Fac'],[(.18,(.013,.10,.17,1)),(.46,(.035,.20,.30,1)),(.69,(.25,.56,.72,1)),(.85,(.67,.86,.94,1))])
    mapping=n.new('ShaderNodeVectorMath');mapping.operation='MULTIPLY';l.new(coord,mapping.inputs[0]);mapping.inputs[1].default_value=(1.1,1.7,.52)
    vor=n.new('ShaderNodeTexVoronoi');vor.feature='DISTANCE_TO_EDGE';socket(vor,'Scale',2.8);l.new(mapping.outputs[0],vor.inputs['Vector'])
    cracks=ramp(n,l,vor.outputs['Distance'],[(0,(.80,.94,1,1)),(.022,(.46,.72,.85,1)),(.067,(.04,.12,.17,1)),(.14,(0,0,0,1))])
    mix=n.new('ShaderNodeMixRGB');mix.blend_type='SCREEN';mix.inputs[0].default_value=.13;l.new(col,mix.inputs[1]);l.new(cracks,mix.inputs[2]);l.new(mix.outputs[0],bs.inputs['Base Color'])
    fine=tex(n,l,coord,13,4)
    rough=ramp(n,l,fine.outputs['Fac'],[(.15,(.085,.085,.085,1)),(.85,(.31,.31,.31,1))]);l.new(rough,bs.inputs['Roughness'])
    bump=n.new('ShaderNodeBump');socket(bump,'Strength',.20);socket(bump,'Distance',.075);l.new(fine.outputs['Fac'],bump.inputs['Height']);l.new(bump.outputs[0],bs.inputs['Normal'])
    l.new(bs.outputs[0],out.inputs['Surface'])
    absorb=n.new('ShaderNodeVolumeAbsorption');socket(absorb,'Color',(.22,.67,.83,1));socket(absorb,'Density',.21);l.new(absorb.outputs[0],out.inputs['Volume'])
    return m
ice=ice_material()
def wall(name,side='left',edge=-2.65,ybase=-.4,zlow=-5.0,zhigh=5.0,seed=1):
    # Closed volumetric mesh. Broad sculpted front face; independently varying outline.
    nx,nz=38,100;v=[];faces=[]
    for back in range(2):
      for j in range(nz+1):
        z=zlow+(zhigh-zlow)*j/nz
        e=edge+.48*noise.fractal(Vector((seed*.42,z*.53,1.7)),.92,2.1,4)+.15*sin(z*2.9+seed)+.055*noise.noise(Vector((z*7.2,seed,2.1)))
        for i in range(nx+1):
          u=i/nx;x=-11+(e+11)*u
          if side=='right':x=-x
          p=Vector((x*.68+z*.32,z*.47-x*.27,seed*.7))
          d=noise.fractal(p,.91,2.05,4)
          ridge=1.0-abs(noise.noise(Vector((x*.72-z*.37,z*.36+x*.18,seed))))
          y=ybase+(.92*d+.48*ridge)*(.55+.45*u)
          # Sculpted curved ice edge, without periodic horizontal ledges.
          y+=1.15*(u**9)+.11*noise.noise(Vector((z*3.1,u*6,seed)))
          if back:y+=3.8+.35*sin(z*.9)
          v.append((x,y,z))
    row=nx+1;layer=row*(nz+1)
    for j in range(nz):
      for i in range(nx):
        k=j*row+i
        faces.append((k,k+1,k+1+row,k+row))
        faces.append(tuple(layer+x for x in (k,k+row,k+row+1,k+1)))
    border=list(range(row))+[j*row+nx for j in range(1,nz+1)]+[nz*row+i for i in range(nx-1,-1,-1)]+[j*row for j in range(nz-1,0,-1)]
    for i,k in enumerate(border):
      b=border[(i+1)%len(border)];faces.append((k,k+layer,b+layer,b))
    me=bpy.data.meshes.new(name);me.from_pydata(v,[],faces);me.update()
    ob=bpy.data.objects.new(name,me);s.collection.objects.link(ob);ob.data.materials.append(ice)
    # Correct winding (mirrored cave wall).
    bpy.context.view_layer.objects.active=ob;ob.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT');bpy.ops.mesh.normals_make_consistent(inside=False);bpy.ops.object.mode_set(mode='OBJECT');ob.select_set(False)
    for p in me.polygons:p.use_smooth=True
    return ob
wall('Primary iceberg',edge=-3.4 if a.scene=='chat' else -4.6,seed=4)
if a.scene=='call':
    wall('Far cave wall',side='right',edge=-6.4,ybase=1.6,seed=11)
    for k,loc,scale in [(0,(-5.6,1.5,-3.75),(2.4,1.7,1.0)),(1,(6.3,2.0,-3.9),(2.9,2.0,1.2))]:
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4,radius=1,location=loc)
        rock=bpy.context.object;rock.name='Glacier foot '+str(k);rock.scale=scale
        for v in rock.data.vertices:
            v.co*=1+.20*noise.fractal(v.co*3+Vector((k,2,1)),.9,2,3)
        rock.data.materials.append(ice)
        for poly in rock.data.polygons:poly.use_smooth=True
# The visible water is a real deforming mesh above the camera, with a reflective underside.
m,n,l=mat('Undulating water surface')
out=n.new('ShaderNodeOutputMaterial');bs=n.new('ShaderNodeBsdfPrincipled')
socket(bs,'Base Color',(.055,.28,.39,1));socket(bs,'Roughness',.12);socket(bs,'IOR',1.333);socket(bs,'Transmission Weight',.78)
coord=n.new('ShaderNodeTexCoord').outputs['Object'];fine=tex(n,l,coord,1.35,3)
bump=n.new('ShaderNodeBump');socket(bump,'Strength',.36);socket(bump,'Distance',.13);l.new(fine.outputs['Fac'],bump.inputs['Height']);l.new(bump.outputs[0],bs.inputs['Normal'])
# Art-directed caustic approximation on the actual wave geometry. Broad, warped
# cellular boundaries produce highlights rather than a flat screen-space wire grid.
warp=n.new('ShaderNodeTexNoise');warp.noise_dimensions='4D';socket(warp,'Scale',.72);socket(warp,'Detail',2);l.new(coord,warp.inputs['Vector'])
shift=n.new('ShaderNodeVectorMath');shift.operation='SCALE';shift.inputs['Scale'].default_value=1.65;l.new(warp.outputs['Color'],shift.inputs[0])
add=n.new('ShaderNodeVectorMath');add.operation='ADD';l.new(coord,add.inputs[0]);l.new(shift.outputs[0],add.inputs[1])
ca=n.new('ShaderNodeTexVoronoi');ca.feature='DISTANCE_TO_EDGE';socket(ca,'Scale',1.18);l.new(add.outputs[0],ca.inputs['Vector'])
high=ramp(n,l,ca.outputs['Distance'],[(0,(.65,1.1,1.4,1)),(.026,(.20,.52,.73,1)),(.085,(.025,.11,.19,1)),(.18,(.006,.035,.065,1))])
l.new(high,bs.inputs['Emission Color']);socket(bs,'Emission Strength',1.25)
l.new(bs.outputs[0],out.inputs['Surface'])
nx,ny=104,84
vertices=[(-24+48*i/nx,-14+72*j/ny,3.25) for j in range(ny+1) for i in range(nx+1)]
faces=[(j*(nx+1)+i,j*(nx+1)+i+1,(j+1)*(nx+1)+i+1,(j+1)*(nx+1)+i) for j in range(ny) for i in range(nx)]
me=bpy.data.meshes.new('Water mesh');me.from_pydata(vertices,[],faces);me.update()
water=bpy.data.objects.new('Water surface',me);s.collection.objects.link(water);water.data.materials.append(m)
for p in me.polygons:p.use_smooth=True
# A luminous water-surface canopy above the refracting mesh.
m,n,l=mat('Skylight canopy')
out=n.new('ShaderNodeOutputMaterial');e=n.new('ShaderNodeEmission');coord=n.new('ShaderNodeTexCoord').outputs['Object'];cloud=tex(n,l,coord,.48,4);col=ramp(n,l,cloud.outputs['Fac'],[(.20,(.018,.12,.23,1)),(.48,(.08,.34,.49,1)),(.72,(.50,.85,1,1)),(.86,(.95,1,1,1))]);l.new(col,e.inputs['Color']);socket(e,'Strength',1.1);l.new(e.outputs[0],out.inputs['Surface'])
bpy.ops.mesh.primitive_plane_add(size=100,location=(0,20,3.9));bpy.context.object.name='Soft sky above water';bpy.context.object.data.materials.append(m)
# Physically scattered beams in an actual participating medium.
m,n,l=mat('Ocean volume')
out=n.new('ShaderNodeOutputMaterial');vol=n.new('ShaderNodeVolumePrincipled')
socket(vol,'Color',(.20,.47,.62,1));socket(vol,'Density',.019);socket(vol,'Anisotropy',.48)
l.new(vol.outputs['Volume'],out.inputs['Volume'])
bpy.ops.mesh.primitive_cube_add(size=2,location=(0,15,-1));ob=bpy.context.object;ob.name='Water volume';ob.scale=(28,36,4.15);ob.data.materials.append(m)
def light(name,kind,loc,target,energy,color,size=4):
    d=bpy.data.lights.new(name,kind);d.energy=energy;d.color=color
    if kind=='AREA':d.shape='DISK';d.size=size
    if kind=='SPOT':d.spot_size=size;d.spot_blend=.72;d.shadow_soft_size=.25
    o=bpy.data.objects.new(name,d);s.collection.objects.link(o);o.location=loc;aim(o,target);return o
light('Ice rim','AREA',(0,-1,3.8),(-4,.5,0),850,(.56,.87,1),5)
light('Deep fill','AREA',(-.1,-5,1),(-3.8,1,0),460,(.35,.64,.87),7)
beams=[]
for i in range(4):
    x=.1+i*1.05;y=-.4+i*.42
    o=light('Refracted sun '+str(i),'SPOT',(x,y,3.10),(x-1.8,y+3.4,-4),820+180*i,(.58,.86,1),.24+i*.034)
    o.data.spot_blend=.95;o.data.shadow_soft_size=.45
    if hasattr(o,'visible_camera'):o.visible_camera=False
    beams.append((o,820+180*i))
bpy.ops.object.camera_add(location=(0,-11,0.05));cam=bpy.context.object;cam.name='Locked interface camera';cam.data.lens=34;aim(cam,(0,2,.94));s.camera=cam
# Soft distant water backdrop, with a real spatial falloff of illumination.
m,n,l=mat('Distant water')
out=n.new('ShaderNodeOutputMaterial');e=n.new('ShaderNodeEmission');coord=n.new('ShaderNodeTexCoord').outputs['Generated']
sep=n.new('ShaderNodeSeparateXYZ');l.new(coord,sep.inputs[0])
col=ramp(n,l,sep.outputs['Z'],[(0,(.002,.015,.025,1)),(.4,(.002,.027,.048,1)),(.8,(.018,.15,.24,1)),(1,(.085,.37,.48,1))])
l.new(col,e.inputs['Color']);socket(e,'Strength',1.15);l.new(e.outputs[0],out.inputs['Surface'])
bpy.ops.mesh.primitive_cube_add(size=2,location=(0,42,0));back=bpy.context.object;back.scale=(35,.05,14);back.data.materials.append(m)
# Periodic waves, no camera motion: interface remains stable, loop has no seam.
def animate(phase):
    # W and coordinate shifts are periodic, so the seam matches exactly.
    warp.inputs['W'].default_value=.35*cos(phase)
    for v,(x,y,z) in zip(water.data.vertices,vertices):
      v.co.z=z+.085*sin(.95*x+.68*y+phase)+.048*sin(2.35*x-.93*y-2*phase)+.022*cos(3.7*x+2.1*y+phase)
    water.data.update()
    for i,(o,power) in enumerate(beams):
      o.data.energy=power*(.91+.09*cos(phase+i*1.6))
      aim(o,(o.location.x-1.8+.22*sin(phase+i),o.location.y+3.4+.2*cos(phase+i),-4))
for i in range(a.start,a.end if a.end is not None else a.frames):
    animate(2*pi*i/max(1,a.frames))
    s.render.filepath=os.path.abspath(os.path.join(a.out,f'{a.scene}-{i:03d}.png'))
    try:
        bpy.ops.render.render(write_still=True)
    except RuntimeError as err:
        if 'denois' not in str(err).lower():raise
        print('Denoiser unavailable; retrying without denoising',flush=True)
        s.cycles.use_denoising=False
        s.cycles.samples=max(a.samples,64)
        bpy.ops.render.render(write_still=True)
    if not os.path.isfile(s.render.filepath):raise RuntimeError('Missing rendered frame')
if a.frames==1:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(os.path.join(a.out,a.scene+'.blend')))
