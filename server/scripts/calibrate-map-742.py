import argparse

import cv2
import numpy as np
from PIL import Image, ImageOps


def calibrate(reference_path, source_path, output_path):
    """Align Bu3nyy's 7.42 render to the existing square replay coordinate space."""
    Image.MAX_IMAGE_PIXELS = 250_000_000
    resolution = 1800
    size = 2560
    with Image.open(reference_path) as image:
        reference = ImageOps.fit(image.convert('RGB'), (resolution, resolution))
    with Image.open(source_path) as image:
        source = image.convert('RGB')
    target = source.resize((resolution, resolution))
    sift = cv2.SIFT_create(nfeatures=12000)

    def features(image):
        return sift.detectAndCompute(cv2.cvtColor(np.array(image), cv2.COLOR_RGB2GRAY), None)

    old_keys, old_features = features(reference)
    new_keys, new_features = features(target)
    pairs = cv2.BFMatcher().knnMatch(old_features, new_features, k=2)
    good = [first for first, second in pairs if first.distance < 0.7 * second.distance]
    old = np.float32([old_keys[match.queryIdx].pt for match in good])
    new = np.float32([new_keys[match.trainIdx].pt for match in good])
    transform, accepted = cv2.estimateAffine2D(old, new, method=cv2.RANSAC, ransacReprojThreshold=3, maxIters=10000)
    if transform is None:
        raise ValueError('Could not register the top-down renders')
    inliers = accepted.ravel().astype(bool)
    accepted_old = old[inliers]
    quadrants = np.bincount((accepted_old[:, 0] > resolution / 2).astype(int) +
                            2 * (accepted_old[:, 1] > resolution / 2), minlength=4)
    predicted = cv2.transform(accepted_old[None, :, :], transform)[0]
    error = np.linalg.norm(predicted - new[inliers], axis=1)
    if min(quadrants) < 100 or np.percentile(error, 95) > 2:
        raise ValueError('Registration does not have enough agreement across the map')
    print(f'{len(accepted_old)} aligned points; 95th-percentile residual {np.percentile(error, 95):.2f}px at {resolution}px')

    # Match the coordinate bounds used by analytics.analysis.spatial in production.
    old_min_x, old_max_x, old_min_y, old_max_y = 7487, 25809, 7693, 26015
    new_min, new_max = 6912, 25856
    scale_x = resolution / (old_max_x - old_min_x)
    scale_y = resolution / (old_max_y - old_min_y)
    step = (new_max - new_min) / size
    reference_pixels = np.array([
        [step * scale_x, 0, (new_min - old_min_x) * scale_x],
        [0, step * scale_y, (old_max_y - new_max) * scale_y],
        [0, 0, 1],
    ])
    original_pixels = np.diag([source.width / resolution, source.height / resolution])
    affine = original_pixels @ transform @ reference_pixels
    result = source.transform((size, size), Image.Transform.AFFINE, tuple(affine.ravel()),
                              resample=Image.Resampling.BICUBIC)
    result.save(output_path, quality=86, method=6)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Register a 7.42 top-down image to the replay map')
    parser.add_argument('reference', help='Existing calibrated 7.41 WebP')
    parser.add_argument('source', help='Original 7.42 render')
    parser.add_argument('output', help='Output WebP')
    args = parser.parse_args()
    calibrate(args.reference, args.source, args.output)
