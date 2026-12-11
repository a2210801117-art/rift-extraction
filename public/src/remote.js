// 远端玩家：合作模式下的队友显示 / 敌人 AI 的目标接口
import * as THREE from 'three';
import { makeChampionModel, upgradeChampionModel, animHumanoid, updateChampionAnimation, playChampionSkillMotion, cancelChampionSkillMotion, playChampionAttackMotion, cancelChampionAttackMotion, attachApexArmor } from './models.js';
import { angleDiff, dist2 } from './util.js';

export class RemotePlayer {
  constructor(raid, info, visual = true) {
    this.raid = raid;
    this.id = info.id;
    this.name = info.name || '玩家' + info.id;
    this.heroId = info.hero || 'ezreal';
    this.isRemote = true;
    this.isRemotePlayer = true;
    this.isBot = !!info.isBot;
    this.team = info.team || 'remote';
    this.teamId = info.teamId ?? null;
    this.side = info.team || 'blue';
    this.bot = !!info.isBot;
    this.radius = 0.6;
    this.pos = new THREE.Vector3(0, 0, 0);
    this.yaw = 0;
    this.visualYaw = 0;
    this.attackFacingYaw = 0;
    this.attackFacingT = 0;
    this.skillFacingYaw = 0;
    this.skillFacingT = 0;
    this.skillFacingCastId = null;
    this.activeAttackSequence = null;
    this.hp = 100;
    this.maxHp = 100;
    this.level = 1;
    this.kills = 0;
    this.augments = [];
    this.armorTier = 0;
    this.moving = false;
    this.atkAnim = 0;
    this.attackSequence = 0;
    this.dead = false;
    this.downed = false;
    this.pendingDeath = false;
    this.stealthed = false;
    this.channeling = false;
    this.extracted = false;
    this.dots = [];
    this.removed = false;
    this.tx = 0;
    this.tz = 0;
    this.tyaw = 0;
    this.hasPos = false;
    this.animT = Math.random() * 10;
    this.deadT = 0;
    this.visual = visual;
    this.model = null;
    this.bar = null;
    if (visual) {
      this.model = makeChampionModel(this.heroId);
      this.baseModelScale=this.model.group.scale.clone();
      this.model.group.visible = false;
      raid.scene.add(this.model.group);
      this.modelReady = upgradeChampionModel(this.model, this.heroId).catch((err) => {
        console.warn(`远端英雄模型加载失败，保留本地备用模型：${this.heroId}`, err);
        return false;
      });
      this.modelReady.then(()=>this.syncAugmentVisuals());
      this.modelReady.then(()=>{
        if(this.pendingSkill){const pending=this.pendingSkill;this.pendingSkill=null;if(this.model?.external&&performance.now()-pending.at<=240){this.activeSkillCastId=pending.id;playChampionSkillMotion(this.model,this.heroId,pending.key,pending.id,pending.options);}}
        if(this.pendingAttack){this.pendingAttack=false;const sequence=this.pendingAttackSequence,interval=this.pendingAttackInterval,hitDelay=this.pendingAttackHitDelay,targetYaw=this.pendingAttackYaw;this.pendingAttackSequence=null;this.attackFacingYaw=Number.isFinite(targetYaw)?targetYaw:this.yaw;this.attackFacingT=Math.max(.28,(hitDelay||0)+.16);playChampionAttackMotion(this.model,this.heroId,sequence,interval,hitDelay);}
      });
    }
  }

  // ---------- 敌人 AI 目标接口（伤害由对方客户端自行结算） ----------
  isHiddenFrom() {
    return false;
  }

  addSlow() {}

  cc() {}

  interrupt() {}

  playSkill(key, castId = null, options = {}){
    this.activeSkillCastId=castId;
    this.skillFacingCastId=castId;
    this.skillFacingYaw=Number.isFinite(options.facingYaw)?options.facingYaw:this.yaw;
    this.skillFacingT=Math.max(.2,Number(options.facingHold)||.42);
    if(!this.model||!this.model.external){this.pendingSkill={key,id:castId,at:performance.now(),options};return;}
    playChampionSkillMotion(this.model,this.heroId,key,castId,options);
  }

  cancelSkill(castId){
    if(this.pendingSkill?.id===castId)this.pendingSkill=null;
    if(this.activeSkillCastId!==castId)return;
    cancelChampionSkillMotion(this.model,castId);
    this.activeSkillCastId=null;
    if(this.skillFacingCastId===castId){this.skillFacingT=0;this.skillFacingCastId=null;}
  }

  // The attack relay is discrete; snapshots only carry the short-lived state
  // and must not restart the animation every network tick.
  playAttack(interval=.42,hitDelay=null,sequence=null,targetYaw=null){
    this.atkAnim = 1;
    const attackSequence=Number.isInteger(sequence)?sequence:this.attackSequence;
    this.attackSequence=Math.max(this.attackSequence,attackSequence+1);
    this.activeAttackSequence=attackSequence;
    this.attackFacingYaw=Number.isFinite(targetYaw)?targetYaw:this.yaw;
    this.attackFacingT=Math.max(.28,(hitDelay||0)+.16);
    if(!this.model||!this.model.external){this.pendingAttack=true;this.pendingAttackSequence=attackSequence;this.pendingAttackInterval=interval;this.pendingAttackHitDelay=hitDelay;this.pendingAttackYaw=targetYaw;return;}
    playChampionAttackMotion(this.model,this.heroId,attackSequence,interval,hitDelay);
  }

  cancelAttack(sequence){
    if(!Number.isInteger(sequence))return;
    if(this.pendingAttack&&this.pendingAttackSequence===sequence){this.pendingAttack=false;this.pendingAttackSequence=null;this.attackFacingT=0;return;}
    if(this.activeAttackSequence!==sequence)return;
    this.attackFacingT=0;
    cancelChampionAttackMotion(this.model,sequence);
  }

  get slowAmount() {
    return 0;
  }

  // ---------- 快照 ----------
  apply(s) {
    this.tx = s.x;
    this.tz = s.z;
    this.tyaw = s.y;
    this.jumpHeight = Math.max(0, Math.min(2, Number(s.jh) || 0));
    this.moveSpeed = Math.max(0, Number(s.sp) || 0);
    if (!this.hasPos) {
      this.pos.set(s.x, 0, s.z);
      this.yaw = s.y;
      this.visualYaw = this.yaw;
      this.hasPos = true;
    }
    this.hp = s.hp;
    this.maxHp = s.mh || this.maxHp;
    this.level = s.lv || 1;
    this.stats={...(this.stats||{}),ap:Number(s.ap)||0};
    this.kills = s.k || 0;
    if (Array.isArray(s.ag)) this.augments = s.ag.filter((id) => typeof id === 'string');
    this.bloodlineStacks=Math.max(0,Math.min(8,Number(s.bl)||0));
    this.syncAugmentVisuals();
    this.armorTier = s.ar || 0;
    this.moving = !!s.mv;
    this.atkAnim = Math.max(this.atkAnim,Number(s.at)||0);
    this.dead = !!s.dd;
    this.downed = !!s.dn;
    this.stealthed = !!s.st;
    this.channeling = !!s.ch;
    if (s.ti != null) this.teamId = s.ti;
    if (s.tm) { this.team = s.tm; this.side = s.tm; }
    this.bot = !!(s.bot ?? s.b ?? this.bot);
  }

  syncAugmentVisuals(){
    const g=this.model?.group,base=this.baseModelScale;
    if(!g||!base)return;
    const colossus=this.augments.includes('colossus_form'),apex=this.augments.includes('apex_plating');
    if(apex)attachApexArmor(this.model);
    const blood=1.025**(this.bloodlineStacks||0),heart=this.augments.includes('heart_of_titan')?1.07:1;
    const desperate=this.augments.includes('last_stand')&&this.maxHp>0&&this.hp/this.maxHp<.35?1.12:1;
    g.scale.set(base.x*blood*heart*desperate*(colossus?1.05:1)*(apex?1.15:1),base.y*blood*heart*desperate*(colossus?1.22:1)*(apex?1.08:1),base.z*blood*heart*desperate*(colossus?1.05:1)*(apex?1.15:1));
  }

  update(dt) {
    this.animT += dt;
    if (this.atkAnim > 0) this.atkAnim = Math.max(0, this.atkAnim - dt * 4);
    if (!this.hasPos) return;
    const k = Math.min(1, dt * 14);
    this.pos.x += (this.tx - this.pos.x) * k;
    this.pos.z += (this.tz - this.pos.z) * k;
    this.pos.y += ((this.jumpHeight || 0) - this.pos.y) * k;
    this.yaw += angleDiff(this.yaw, this.tyaw) * Math.min(1, dt * 14);
    this.attackFacingT = Math.max(0, this.attackFacingT - dt);
    this.skillFacingT = Math.max(0, this.skillFacingT - dt);
    if(this.skillFacingT<=0)this.skillFacingCastId=null;
    if (!this.visual) return;
    const raid = this.raid, p = raid.player;
    const g = this.model.group;
    const d = dist2(this.pos.x, this.pos.z, p.pos.x, p.pos.z);
    // 隐身且远离时不可见
    const hide = this.stealthed && d > 6;
    g.visible = !hide;
    if (this.dead) {
      this.deadT += dt;
      g.rotation.x = -Math.min(1, this.deadT * 2) * (Math.PI / 2);
    } else {
      this.deadT = 0;
      g.rotation.x = 0;
    }
    g.position.set(this.pos.x, this.pos.y, this.pos.z);
    const desiredFacing = this.skillFacingT > 0 ? this.skillFacingYaw : this.attackFacingT > 0 ? this.attackFacingYaw : this.yaw;
    this.visualYaw += angleDiff(this.visualYaw, desiredFacing) * Math.min(1, dt * 20);
    g.rotation.y = this.visualYaw;
    // 角色换成无骨骼 GLB 单体雕塑后，model.parts 不再有 legL/armL 等部件，
    // animHumanoid 会直接抛异常并中断整个 update（联机队友消失）。
    // 这里做能力判断：有完整部件才走程序化骨骼动画，否则交给 GLB 自身的 mixer / 整体位移。
    if (this.model && this.model.parts && this.model.parts.legL && this.model.parts.armL) {
      animHumanoid(this.model, this.animT, this.moving, this.atkAnim);
    } else if (this.model && this.model.external && this.model.external.mixer) {
      this.model.motion={height:this.pos.y,grounded:this.pos.y<.025,speed:this.moveSpeed};
      updateChampionAnimation(this.model,dt,this.moving,this.moveSpeed>6,this.atkAnim);
    }
    // 头顶名称与血条
    const show = !hide && d < 70 && !this.extracted;
    if (show && !this.bar) {
      this.bar = raid.fx.bar(this.pos.x, 3.3, this.pos.z);
      this.bar.el.classList.add('ally');
    }
    if (this.bar) {
      this.bar.hidden = !show;
      this.bar.pos.set(this.pos.x, 3.3, this.pos.z);
      this.bar.name.textContent = `${this.name} · Lv.${this.level}`;
      this.bar.el.style.width = '110px';
      this.bar.fill.style.width = Math.max(0, (this.hp / this.maxHp) * 100) + '%';
      this.bar.shield.style.width = '0%';
    }
    // 队友挡在相机与本地玩家之间时淡出，避免大个子模型遮住视野。
    // 名字/血条同步淡化，否则会出现"人看不见但字还挂着"的错位感。
    this.setOcclusionFade(this.occludedByCamera ? 0.28 : 1);
  }

  // 镜头遮挡淡出：整组材质半透明；恢复时回到不透明以免长期走透明管线
  setOcclusionFade(alpha) {
    if (this._fadeAlpha === alpha) return;
    this._fadeAlpha = alpha;
    const transparent = alpha < 0.999;
    const g = this.model && this.model.group;
    if (g) {
      g.traverse((o) => {
        if (!o.isMesh || !o.material || o.userData.shadow) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) {
          if (!m) continue;
          if (m.transparent !== transparent) {
            m.transparent = transparent;
            m.needsUpdate = true;
          }
          m.opacity = transparent ? alpha : 1;
          m.depthWrite = !transparent;
        }
      });
    }
    if (this.bar && this.bar.el) this.bar.el.style.opacity = transparent ? String(Math.max(0.35, alpha + 0.15)) : '';
  }

  dispose() {
    this.removed = true;
    if (this.model) this.raid.scene.remove(this.model.group);
    if (this.bar) {
      this.raid.fx.removeLabel(this.bar);
      this.bar = null;
    }
  }
}
