'use client';

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';

export interface SciFiGlobeProps {
    /** Merged after the default height classes, e.g. `h-[360px]`. */
    className?: string;
    /** Set false to skip the pointer-parallax listener. */
    parallax?: boolean;
}

/**
 * The AXI hero object: a wireframe icosahedron core inside two tilted orbital
 * rings, wrapped in a swarming particle shell and a distant star field.
 *
 * Everything is built from primitive geometry - no assets to fetch, nothing to
 * fail - and every allocation is tracked so the cleanup pass disposes of it.
 * Animation is skipped entirely when the visitor asks for reduced motion.
 */
export function SciFiGlobe({ className, parallax = true }: SciFiGlobeProps) {
    const containerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;

        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(
            45,
            Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1),
            0.1,
            1000,
        );
        camera.position.z = 2.8;

        const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.setClearColor(0x000000, 0);
        renderer.setSize(Math.max(container.clientWidth, 1), Math.max(container.clientHeight, 1));
        container.appendChild(renderer.domElement);

        /* Every geometry / material created below is registered here so the
           unmount path can release GPU memory instead of waiting for GC. */
        const disposables: Array<{ dispose(): void }> = [];
        const track = <T extends { dispose(): void }>(value: T): T => {
            disposables.push(value);
            return value;
        };

        // 1. Inner holographic core (wireframe icosahedron)
        const core = new THREE.Mesh(
            track(new THREE.IcosahedronGeometry(0.85, 2)),
            track(
                new THREE.MeshBasicMaterial({
                    color: 0x10b981, // Emerald
                    wireframe: true,
                    transparent: true,
                    opacity: 0.32,
                }),
            ),
        );
        scene.add(core);

        // 1b. Additive glow behind the wireframe
        const glow = new THREE.Mesh(
            track(new THREE.IcosahedronGeometry(0.72, 1)),
            track(
                new THREE.MeshBasicMaterial({
                    color: 0x10b981,
                    transparent: true,
                    opacity: 0.14,
                    blending: THREE.AdditiveBlending,
                    depthWrite: false,
                }),
            ),
        );
        scene.add(glow);

        // 2. Orbital sci-fi rings, each carrying a travelling node
        const ringGeo = track(new THREE.RingGeometry(1.2, 1.22, 96));
        const ringMat = track(
            new THREE.MeshBasicMaterial({
                color: 0x34d399,
                side: THREE.DoubleSide,
                transparent: true,
                opacity: 0.4,
            }),
        );

        const ring1 = new THREE.Mesh(ringGeo, ringMat);
        ring1.rotation.x = Math.PI / 3;
        scene.add(ring1);

        const ring2 = new THREE.Mesh(ringGeo, ringMat);
        ring2.rotation.x = -Math.PI / 4;
        ring2.rotation.y = Math.PI / 6;
        scene.add(ring2);

        const nodeGeo = track(new THREE.SphereGeometry(0.035, 12, 12));
        const nodeMat = track(new THREE.MeshBasicMaterial({ color: 0x6ee7b7, transparent: true, opacity: 0.95 }));
        const node1 = new THREE.Mesh(nodeGeo, nodeMat);
        const node2 = new THREE.Mesh(nodeGeo, nodeMat);
        scene.add(node1, node2);

        // 3. Swarming neural particle field
        const particleCount = 700;
        const positions = new Float32Array(particleCount * 3);
        for (let i = 0; i < particleCount * 3; i += 3) {
            const u = Math.random();
            const v = Math.random();
            const theta = u * 2.0 * Math.PI;
            const phi = Math.acos(2.0 * v - 1.0);
            const r = 1.0 + Math.random() * 0.45;

            positions[i] = r * Math.sin(phi) * Math.cos(theta);
            positions[i + 1] = r * Math.sin(phi) * Math.sin(theta);
            positions[i + 2] = r * Math.cos(phi);
        }

        const particleGeo = track(new THREE.BufferGeometry());
        particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        const particles = new THREE.Points(
            particleGeo,
            track(
                new THREE.PointsMaterial({
                    size: 0.018,
                    color: 0x6ee7b7,
                    transparent: true,
                    opacity: 0.7,
                }),
            ),
        );
        scene.add(particles);

        // 4. Distant star field for depth
        const starCount = 320;
        const starPositions = new Float32Array(starCount * 3);
        for (let i = 0; i < starCount * 3; i += 3) {
            const radius = 6 + Math.random() * 12;
            const theta = Math.random() * Math.PI * 2;
            const phi = Math.acos(2 * Math.random() - 1);
            starPositions[i] = radius * Math.sin(phi) * Math.cos(theta);
            starPositions[i + 1] = radius * Math.sin(phi) * Math.sin(theta);
            starPositions[i + 2] = radius * Math.cos(phi);
        }
        const starGeo = track(new THREE.BufferGeometry());
        starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
        const stars = new THREE.Points(
            starGeo,
            track(
                new THREE.PointsMaterial({
                    size: 0.045,
                    color: 0x6b7280,
                    transparent: true,
                    opacity: 0.65,
                }),
            ),
        );
        scene.add(stars);

        // Sizing: the container may start at 0 width (hidden route), so re-measure
        // on every resize instead of trusting the first read.
        const resize = () => {
            const width = Math.max(container.clientWidth, 1);
            const height = Math.max(container.clientHeight, 1);
            camera.aspect = width / height;
            camera.updateProjectionMatrix();
            renderer.setSize(width, height, false);
        };
        resize();
        const observer = new ResizeObserver(resize);
        observer.observe(container);

        // Pointer parallax — eased so the scene drifts rather than snaps.
        const target = { x: 0, y: 0 };
        const eased = { x: 0, y: 0 };
        const onPointerMove = (event: PointerEvent) => {
            target.x = (event.clientX / window.innerWidth - 0.5) * 2;
            target.y = (event.clientY / window.innerHeight - 0.5) * 2;
        };
        if (parallax) window.addEventListener('pointermove', onPointerMove, { passive: true });

        // Animation loop
        let frameId = 0;
        const clock = new THREE.Clock();

        const animate = () => {
            frameId = requestAnimationFrame(animate);
            const t = clock.getElapsedTime();

            eased.x += (target.x - eased.x) * 0.045;
            eased.y += (target.y - eased.y) * 0.045;

            if (!reduced) {
                core.rotation.y += 0.002;
                core.rotation.x += 0.001;
                glow.rotation.y -= 0.0016;
                core.scale.setScalar(1 + Math.sin(t * 1.3) * 0.03);

                ring1.rotation.z += 0.004;
                ring2.rotation.z -= 0.003;

                particles.rotation.y += 0.0015;
                particles.rotation.x -= 0.0005;
                stars.rotation.y += 0.0004;
            }

            // Travelling nodes ride the rings on the XY plane, then inherit the
            // ring's own tilt from its matrix.
            ring1.updateMatrixWorld();
            ring2.updateMatrixWorld();
            node1.position.set(Math.cos(t * 0.9) * 1.21, Math.sin(t * 0.9) * 1.21, 0).applyMatrix4(ring1.matrixWorld);
            node2.position.set(Math.cos(-t * 0.7) * 1.21, Math.sin(-t * 0.7) * 1.21, 0).applyMatrix4(ring2.matrixWorld);

            camera.position.x = eased.x * 0.22;
            camera.position.y = -eased.y * 0.18;
            camera.lookAt(scene.position);

            renderer.render(scene, camera);
        };
        animate();

        return () => {
            cancelAnimationFrame(frameId);
            window.removeEventListener('pointermove', onPointerMove);
            observer.disconnect();
            for (const item of disposables) item.dispose();
            scene.clear();
            renderer.dispose();
            if (renderer.domElement.parentElement === container) {
                container.removeChild(renderer.domElement);
            }
        };
    }, [parallax]);

    return <div ref={containerRef} className={className ?? 'h-[420px] w-full md:h-[500px]'} aria-hidden />;
}

export default SciFiGlobe;
